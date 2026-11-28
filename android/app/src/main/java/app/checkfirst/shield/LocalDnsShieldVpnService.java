package app.checkfirst.shield;

import android.content.Intent;
import android.net.VpnService;
import android.os.ParcelFileDescriptor;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.nio.ByteBuffer;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * On-Device Loopback DNS Shield (Zero remote VPN server).
 * Routes ONLY DNS queries (10.88.0.1:53) through local TUN, checks queried hostnames
 * against CheckFirst's verified threat list, and returns NXDOMAIN for phishing hosts.
 */
public class LocalDnsShieldVpnService extends VpnService {
    public static final String ACTION_START = "app.checkfirst.shield.DNS_START";
    public static final String ACTION_STOP = "app.checkfirst.shield.DNS_STOP";
    public static final String EXTRA_DOMAINS = "blocked_domains";
    public static final AtomicBoolean IS_RUNNING = new AtomicBoolean(false);

    private ParcelFileDescriptor vpnInterface;
    private Thread workerThread;
    private final Set<String> blockedDomains = Collections.synchronizedSet(new HashSet<>());

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopVpn();
            stopSelf();
            return START_NOT_STICKY;
        }

        if (intent != null && intent.hasExtra(EXTRA_DOMAINS)) {
            String[] list = intent.getStringArrayExtra(EXTRA_DOMAINS);
            if (list != null) {
                blockedDomains.clear();
                for (String d : list) {
                    if (d != null && !d.trim().isEmpty()) {
                        blockedDomains.add(d.trim().toLowerCase());
                    }
                }
            }
        } else if (blockedDomains.isEmpty()) {
            blockedDomains.addAll(NativeUrlFastGuard.getBlockedDomains(this));
        }

        if (vpnInterface == null) {
            startVpn();
        }
        return START_STICKY;
    }

    private void startVpn() {
        try {
            Builder builder = new Builder()
                .setSession("CheckFirst Local DNS Shield")
                .addAddress("10.88.0.2", 32)
                .addDnsServer("10.88.0.1")
                .addRoute("10.88.0.1", 32)
                .setMtu(1500);

            // Prevent VPN loop from our own protected sockets
            builder.addDisallowedApplication(getPackageName());

            vpnInterface = builder.establish();
            if (vpnInterface == null) return;

            IS_RUNNING.set(true);
            workerThread = new Thread(this::runDnsLoop, "CheckFirstDnsLoop");
            workerThread.start();
        } catch (Exception ignored) {
            IS_RUNNING.set(false);
        }
    }

    private void runDnsLoop() {
        try (
            FileInputStream in = new FileInputStream(vpnInterface.getFileDescriptor());
            FileOutputStream out = new FileOutputStream(vpnInterface.getFileDescriptor())
        ) {
            byte[] packet = new byte[4096];
            while (IS_RUNNING.get() && !Thread.currentThread().isInterrupted()) {
                int len = in.read(packet);
                if (len <= 0) continue;
                if (len < 28) continue; // Too short for IPv4 + UDP

                int version = (packet[0] >> 4) & 0x0F;
                if (version != 4) continue;
                int ipHeaderLen = (packet[0] & 0x0F) * 4;
                int protocol = packet[9] & 0xFF;
                if (protocol != 17 || len < ipHeaderLen + 8) continue; // Only UDP

                int dstPort = ((packet[ipHeaderLen + 2] & 0xFF) << 8) | (packet[ipHeaderLen + 3] & 0xFF);
                if (dstPort != 53) continue; // Only DNS

                int dnsOffset = ipHeaderLen + 8;
                int dnsLen = len - dnsOffset;
                if (dnsLen < 12) continue;

                String qName = parseDnsQName(packet, dnsOffset + 12, len);
                byte[] dnsResp;
                if (qName != null && isBlocked(qName)) {
                    dnsResp = buildNxDomainResponse(packet, dnsOffset, dnsLen);
                } else {
                    dnsResp = forwardDnsUpstream(packet, dnsOffset, dnsLen);
                }

                if (dnsResp != null) {
                    byte[] replyIpPacket = wrapUdpIpv4Reply(packet, ipHeaderLen, dnsResp);
                    out.write(replyIpPacket);
                }
            }
        } catch (Exception ignored) {
            // Normal exit when VPN closes
        }
    }

    private boolean isBlocked(String host) {
        String h = host.toLowerCase();
        synchronized (blockedDomains) {
            if (blockedDomains.contains(h)) return true;
            for (String bad : blockedDomains) {
                if (h.endsWith("." + bad)) return true;
            }
        }
        return false;
    }

    private String parseDnsQName(byte[] buf, int offset, int maxLen) {
        StringBuilder sb = new StringBuilder();
        int idx = offset;
        while (idx < maxLen) {
            int labelLen = buf[idx++] & 0xFF;
            if (labelLen == 0) break;
            if (labelLen > 63 || idx + labelLen > maxLen) return null;
            if (sb.length() > 0) sb.append('.');
            for (int i = 0; i < labelLen; i++) {
                sb.append((char) (buf[idx++] & 0xFF));
            }
        }
        return sb.toString();
    }

    private byte[] buildNxDomainResponse(byte[] req, int dnsOff, int dnsLen) {
        byte[] resp = new byte[dnsLen];
        System.arraycopy(req, dnsOff, resp, 0, dnsLen);
        resp[2] = (byte) ((req[dnsOff + 2] & 0x01) | 0x81); // QR=1, RD preserved
        resp[3] = (byte) 0x83; // RA=1, RCODE=3 (NXDOMAIN)
        return resp;
    }

    private byte[] forwardDnsUpstream(byte[] req, int dnsOff, int dnsLen) {
        try (DatagramSocket sock = new DatagramSocket()) {
            protect(sock);
            sock.setSoTimeout(2500);
            DatagramPacket query = new DatagramPacket(req, dnsOff, dnsLen, InetAddress.getByName("1.1.1.1"), 53);
            sock.send(query);
            byte[] buf = new byte[1500];
            DatagramPacket reply = new DatagramPacket(buf, buf.length);
            sock.receive(reply);
            byte[] out = new byte[reply.getLength()];
            System.arraycopy(buf, 0, out, 0, reply.getLength());
            return out;
        } catch (Exception e) {
            return null;
        }
    }

    private byte[] wrapUdpIpv4Reply(byte[] origPacket, int origIpLen, byte[] udpPayload) {
        int ipHeaderLen = 20;
        int udpLen = 8 + udpPayload.length;
        int totalLen = ipHeaderLen + udpLen;
        ByteBuffer bb = ByteBuffer.allocate(totalLen);

        // IPv4 Header
        bb.put((byte) 0x45);
        bb.put((byte) 0x00);
        bb.putShort((short) totalLen);
        bb.putShort((short) 0);
        bb.putShort((short) 0x4000);
        bb.put((byte) 64);
        bb.put((byte) 17); // UDP
        bb.putShort((short) 0); // Checksum placeholder
        // Swap src and dst IPs
        bb.put(origPacket, 16, 4);
        bb.put(origPacket, 12, 4);

        // Compute IPv4 header checksum
        byte[] raw = bb.array();
        int sum = 0;
        for (int i = 0; i < ipHeaderLen; i += 2) {
            sum += ((raw[i] & 0xFF) << 8) | (raw[i + 1] & 0xFF);
        }
        while ((sum >> 16) != 0) sum = (sum & 0xFFFF) + (sum >> 16);
        short csum = (short) (~sum & 0xFFFF);
        bb.putShort(10, csum);

        // UDP Header (swap src & dst ports)
        bb.position(ipHeaderLen);
        bb.put(origPacket, origIpLen + 2, 2); // src port = orig dst (53)
        bb.put(origPacket, origIpLen, 2);     // dst port = orig src
        bb.putShort((short) udpLen);
        bb.putShort((short) 0); // UDP checksum optional in IPv4
        bb.put(udpPayload);

        return bb.array();
    }

    private void stopVpn() {
        IS_RUNNING.set(false);
        if (workerThread != null) {
            workerThread.interrupt();
            workerThread = null;
        }
        try {
            if (vpnInterface != null) {
                vpnInterface.close();
                vpnInterface = null;
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onDestroy() {
        stopVpn();
        super.onDestroy();
    }
}
