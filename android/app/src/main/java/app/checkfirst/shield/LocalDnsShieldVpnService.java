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
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Local zero-battery on-device dual-stack (IPv4 + IPv6) DNS sinkhole VpnService.
 * Captures DNS packets only, checks blocked domains + synced Bloom filter in RAM,
 * returns NXDOMAIN for phishing domains, and forwards safe queries via malware-blocking DNS.
 */
public class LocalDnsShieldVpnService extends VpnService {
    public static final String ACTION_START = "app.checkfirst.shield.START_DNS";
    public static final String ACTION_STOP = "app.checkfirst.shield.STOP_DNS";
    public static final String EXTRA_DOMAINS = "blocked_domains";
    public static final AtomicBoolean IS_RUNNING = new AtomicBoolean(false);

    private ParcelFileDescriptor vpnInterface;
    private Thread workerThread;
    private final Set<String> blockedDomains = new HashSet<>();

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopVpn();
            stopSelf();
            return START_NOT_STICKY;
        }
        String[] incoming = intent != null ? intent.getStringArrayExtra(EXTRA_DOMAINS) : null;
        synchronized (blockedDomains) {
            blockedDomains.clear();
            blockedDomains.addAll(NativeUrlFastGuard.getBlockedDomains(this));
            if (incoming != null) {
                for (String d : incoming) {
                    if (d != null && !d.trim().isEmpty()) {
                        blockedDomains.add(d.trim().toLowerCase(Locale.ROOT));
                    }
                }
            }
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
                .addAddress("fd00:88::2", 128)
                .addDnsServer("fd00:88::1")
                .addRoute("fd00:88::1", 128)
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
                if (len < 28) continue;

                int version = (packet[0] >> 4) & 0x0F;
                if (version == 4) {
                    handleIpv4DnsPacket(packet, len, out);
                } else if (version == 6) {
                    handleIpv6DnsPacket(packet, len, out);
                }
            }
        } catch (Exception ignored) {
            // Normal exit when VPN closes
        }
    }

    private void handleIpv4DnsPacket(byte[] packet, int len, FileOutputStream out) throws Exception {
        int ipHeaderLen = (packet[0] & 0x0F) * 4;
        if (ipHeaderLen < 20 || len < ipHeaderLen + 8) return;
        int protocol = packet[9] & 0xFF;
        if (protocol != 17) return;

        int dstPort = ((packet[ipHeaderLen + 2] & 0xFF) << 8) | (packet[ipHeaderLen + 3] & 0xFF);
        if (dstPort != 53) return;

        int dnsOffset = ipHeaderLen + 8;
        int dnsLen = len - dnsOffset;
        if (dnsLen < 12) return;

        byte[] dnsResp = processDnsPayload(packet, dnsOffset, dnsLen, len);
        if (dnsResp != null) {
            out.write(wrapUdpIpv4Reply(packet, ipHeaderLen, dnsResp));
        }
    }

    private void handleIpv6DnsPacket(byte[] packet, int len, FileOutputStream out) throws Exception {
        if (len < 48) return; // 40-byte IPv6 header + 8-byte UDP header
        int nextHeader = packet[6] & 0xFF;
        if (nextHeader != 17) return;

        int dstPort = ((packet[42] & 0xFF) << 8) | (packet[43] & 0xFF);
        if (dstPort != 53) return;

        int dnsOffset = 48;
        int dnsLen = len - dnsOffset;
        if (dnsLen < 12) return;

        byte[] dnsResp = processDnsPayload(packet, dnsOffset, dnsLen, len);
        if (dnsResp != null) {
            out.write(wrapUdpIpv6Reply(packet, dnsResp));
        }
    }

    private byte[] processDnsPayload(byte[] packet, int dnsOffset, int dnsLen, int packetLen) {
        String qName = parseDnsQName(packet, dnsOffset, dnsOffset + 12, packetLen);
        if (qName != null && isBlocked(qName)) {
            return buildNxDomainResponse(packet, dnsOffset, dnsLen);
        }
        return forwardDnsUpstream(packet, dnsOffset, dnsLen);
    }

    private boolean isBlocked(String host) {
        String h = host.toLowerCase(Locale.ROOT);
        synchronized (blockedDomains) {
            if (blockedDomains.contains(h)) return true;
            for (String bad : blockedDomains) {
                if (h.endsWith("." + bad)) return true;
            }
        }
        return NativeUrlFastGuard.isHostBlocked(this, h);
    }

    /**
     * Parses RFC 1035 DNS labels with guarded compression pointer dereferencing (max 4 jumps).
     */
    private String parseDnsQName(byte[] buf, int dnsBase, int offset, int maxLen) {
        StringBuilder sb = new StringBuilder();
        int idx = offset;
        int jumps = 0;
        while (idx < maxLen) {
            int labelLen = buf[idx++] & 0xFF;
            if (labelLen == 0) break;
            if ((labelLen & 0xC0) == 0xC0) {
                if (idx >= maxLen || ++jumps > 4) return null;
                int ptr = ((labelLen & 0x3F) << 8) | (buf[idx] & 0xFF);
                int target = dnsBase + ptr;
                if (target < dnsBase + 12 || target >= maxLen) return null;
                idx = target;
                continue;
            }
            if (labelLen > 63 || idx + labelLen > maxLen) return null;
            if (sb.length() > 0) sb.append('.');
            for (int i = 0; i < labelLen; i++) {
                sb.append((char) (buf[idx++] & 0xFF));
            }
        }
        return sb.length() > 0 ? sb.toString() : null;
    }

    private byte[] buildNxDomainResponse(byte[] req, int dnsOff, int dnsLen) {
        byte[] resp = new byte[dnsLen];
        System.arraycopy(req, dnsOff, resp, 0, dnsLen);
        resp[2] = (byte) ((req[dnsOff + 2] & 0x01) | 0x81); // QR=1, RD preserved
        resp[3] = (byte) 0x83; // RA=1, RCODE=3 (NXDOMAIN)
        return resp;
    }

    private byte[] forwardDnsUpstream(byte[] req, int dnsOff, int dnsLen) {
        String[] upstreams = { "1.1.1.2", "9.9.9.9" };
        for (String resolver : upstreams) {
            try (DatagramSocket sock = new DatagramSocket()) {
                protect(sock);
                sock.setSoTimeout(2200);
                DatagramPacket query = new DatagramPacket(req, dnsOff, dnsLen, InetAddress.getByName(resolver), 53);
                sock.send(query);
                byte[] buf = new byte[1500];
                DatagramPacket reply = new DatagramPacket(buf, buf.length);
                sock.receive(reply);
                byte[] out = new byte[reply.getLength()];
                System.arraycopy(buf, 0, out, 0, reply.getLength());
                return out;
            } catch (Exception ignored) {
                // Fallback to secondary malware-filtering resolver
            }
        }
        return null;
    }

    private byte[] wrapUdpIpv4Reply(byte[] origPacket, int origIpLen, byte[] udpPayload) {
        int ipHeaderLen = 20;
        int udpLen = 8 + udpPayload.length;
        int totalLen = ipHeaderLen + udpLen;
        ByteBuffer bb = ByteBuffer.allocate(totalLen);

        bb.put((byte) 0x45);
        bb.put((byte) 0x00);
        bb.putShort((short) totalLen);
        bb.putShort((short) 0);
        bb.putShort((short) 0x4000);
        bb.put((byte) 64);
        bb.put((byte) 17); // UDP
        bb.putShort((short) 0);
        bb.put(origPacket, 16, 4);
        bb.put(origPacket, 12, 4);

        byte[] raw = bb.array();
        int sum = 0;
        for (int i = 0; i < ipHeaderLen; i += 2) {
            sum += ((raw[i] & 0xFF) << 8) | (raw[i + 1] & 0xFF);
        }
        while ((sum >> 16) != 0) sum = (sum & 0xFFFF) + (sum >> 16);
        bb.putShort(10, (short) (~sum & 0xFFFF));

        bb.position(ipHeaderLen);
        bb.put(origPacket, origIpLen + 2, 2);
        bb.put(origPacket, origIpLen, 2);
        bb.putShort((short) udpLen);
        bb.putShort((short) 0);
        bb.put(udpPayload);
        return raw;
    }

    private byte[] wrapUdpIpv6Reply(byte[] origPacket, byte[] udpPayload) {
        int ipHeaderLen = 40;
        int udpLen = 8 + udpPayload.length;
        int totalLen = ipHeaderLen + udpLen;
        ByteBuffer bb = ByteBuffer.allocate(totalLen);

        // IPv6 fixed 40-byte header
        bb.put((byte) 0x60);
        bb.put((byte) 0x00);
        bb.putShort((short) 0);
        bb.putShort((short) udpLen);
        bb.put((byte) 17); // Next Header: UDP
        bb.put((byte) 64); // Hop Limit
        bb.put(origPacket, 24, 16); // Src = orig Dst
        bb.put(origPacket, 8, 16);  // Dst = orig Src

        // UDP header
        bb.put(origPacket, 42, 2);  // Src Port = 53
        bb.put(origPacket, 40, 2);  // Dst Port = orig Src Port
        bb.putShort((short) udpLen);
        bb.putShort((short) 0);     // Checksum placeholder
        bb.put(udpPayload);

        byte[] raw = bb.array();
        // Mandatory IPv6 UDP checksum over pseudo-header (src16 + dst16 + udpLen + nextHdr=17) + UDP datagram
        int sum = 0;
        for (int i = 8; i < 40; i += 2) {
            sum += ((raw[i] & 0xFF) << 8) | (raw[i + 1] & 0xFF);
        }
        sum += (udpLen >> 16) & 0xFFFF;
        sum += udpLen & 0xFFFF;
        sum += 17;
        for (int i = ipHeaderLen; i < totalLen; i += 2) {
            int hi = raw[i] & 0xFF;
            int lo = (i + 1 < totalLen) ? (raw[i + 1] & 0xFF) : 0;
            sum += (hi << 8) | lo;
        }
        while ((sum >> 16) != 0) sum = (sum & 0xFFFF) + (sum >> 16);
        int csum = ~sum & 0xFFFF;
        if (csum == 0) csum = 0xFFFF;
        bb.putShort(ipHeaderLen + 6, (short) csum);

        return raw;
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
