package app.checkfirst.shield.native

import android.content.Intent
import android.net.VpnService
import android.os.ParcelFileDescriptor
import android.util.Log
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.util.Locale
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.atomic.AtomicBoolean

class LocalDnsShieldVpnService : VpnService() {
    companion object {
        const val ACTION_START = "app.checkfirst.shield.START_DNS"
        const val ACTION_STOP = "app.checkfirst.shield.STOP_DNS"
        const val EXTRA_DOMAINS = "blocked_domains"
        private const val TAG = "CheckFirstDnsVpn"
        private const val UPSTREAM_PRIMARY = "1.1.1.2"
        private const val UPSTREAM_SECONDARY = "9.9.9.9"

        val IS_RUNNING = AtomicBoolean(false)
    }

    private val running = AtomicBoolean(false)
    private val blockedDomains = CopyOnWriteArraySet<String>()
    private var vpnInterface: ParcelFileDescriptor? = null
    private var workerThread: Thread? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopShield()
            return START_NOT_STICKY
        }

        val list = intent?.getStringArrayListExtra(EXTRA_DOMAINS)
        val merged = LinkedHashSet<String>(NativeUrlFastGuard.getBlockedDomains(this))
        list?.forEach { d ->
            val clean = d.trim().lowercase(Locale.US)
            if (clean.isNotEmpty()) merged.add(clean)
        }
        blockedDomains.clear()
        blockedDomains.addAll(merged)

        if (!running.get()) {
            startShield()
        }
        return START_STICKY
    }

    private fun startShield() {
        val builder = Builder()
            .setSession("CheckFirst On-Device DNS Shield")
            .addAddress("10.88.0.2", 32)
            .addDnsServer("10.88.0.1")
            .addRoute("10.88.0.1", 32)
            .addAddress("fd00:88::2", 128)
            .addDnsServer("fd00:88::1")
            .addRoute("fd00:88::1", 128)
            .setMtu(1500)
        runCatching { builder.addDisallowedApplication(packageName) }

        vpnInterface = builder.establish() ?: run {
            stopSelf()
            return
        }

        running.set(true)
        IS_RUNNING.set(true)
        workerThread = Thread(::runDnsLoop, "CheckFirst-DNS-Loop").apply { start() }
    }

    private fun runDnsLoop() {
        val pfd = vpnInterface ?: return
        val input = FileInputStream(pfd.fileDescriptor)
        val output = FileOutputStream(pfd.fileDescriptor)
        val buf = ByteArray(4096)

        try {
            while (running.get()) {
                val len = input.read(buf)
                if (len <= 0) {
                    if (len < 0) break
                    continue
                }
                val ipVer = (buf[0].toInt() ushr 4) and 0x0F
                if (ipVer == 4 && len >= 28) {
                    handleIpv4Dns(buf, len, output)
                } else if (ipVer == 6 && len >= 48) {
                    handleIpv6Dns(buf, len, output)
                }
            }
        } catch (e: Exception) {
            if (running.get()) Log.w(TAG, "DNS loop ended", e)
        }
    }

    private fun handleIpv4Dns(packet: ByteArray, len: Int, output: FileOutputStream) {
        val ihl = (packet[0].toInt() and 0x0F) * 4
        if (ihl < 20 || len < ihl + 8) return
        if ((packet[9].toInt() and 0xFF) != 17) return
        val dstPort = ((packet[ihl + 2].toInt() and 0xFF) shl 8) or (packet[ihl + 3].toInt() and 0xFF)
        if (dstPort != 53) return

        val dnsOffset = ihl + 8
        val dnsLen = len - dnsOffset
        if (dnsLen < 12) return

        val dnsReply = processDnsQuery(packet, dnsOffset, dnsLen) ?: return
        val replyLen = ihl + 8 + dnsReply.size
        val reply = ByteArray(replyLen)
        System.arraycopy(packet, 0, reply, 0, ihl)
        System.arraycopy(packet, 16, reply, 12, 4)
        System.arraycopy(packet, 12, reply, 16, 4)
        reply[2] = ((replyLen ushr 8) and 0xFF).toByte()
        reply[3] = (replyLen and 0xFF).toByte()
        reply[10] = 0; reply[11] = 0
        val ipSum = ipChecksum(reply, 0, ihl)
        reply[10] = ((ipSum ushr 8) and 0xFF).toByte()
        reply[11] = (ipSum and 0xFF).toByte()

        reply[ihl] = packet[ihl + 2]
        reply[ihl + 1] = packet[ihl + 3]
        reply[ihl + 2] = packet[ihl]
        reply[ihl + 3] = packet[ihl + 1]
        val udpLen = 8 + dnsReply.size
        reply[ihl + 4] = ((udpLen ushr 8) and 0xFF).toByte()
        reply[ihl + 5] = (udpLen and 0xFF).toByte()
        reply[ihl + 6] = 0; reply[ihl + 7] = 0
        System.arraycopy(dnsReply, 0, reply, ihl + 8, dnsReply.size)

        output.write(reply)
    }

    private fun handleIpv6Dns(packet: ByteArray, len: Int, output: FileOutputStream) {
        if ((packet[6].toInt() and 0xFF) != 17 || len < 48) return
        val ihl = 40
        val dstPort = ((packet[ihl + 2].toInt() and 0xFF) shl 8) or (packet[ihl + 3].toInt() and 0xFF)
        if (dstPort != 53) return

        val dnsOffset = ihl + 8
        val dnsLen = len - dnsOffset
        if (dnsLen < 12) return

        val dnsReply = processDnsQuery(packet, dnsOffset, dnsLen) ?: return
        val udpLen = 8 + dnsReply.size
        val reply = ByteArray(ihl + udpLen)
        System.arraycopy(packet, 0, reply, 0, ihl)
        System.arraycopy(packet, 24, reply, 8, 16)
        System.arraycopy(packet, 8, reply, 24, 16)
        reply[4] = ((udpLen ushr 8) and 0xFF).toByte()
        reply[5] = (udpLen and 0xFF).toByte()

        reply[ihl] = packet[ihl + 2]
        reply[ihl + 1] = packet[ihl + 3]
        reply[ihl + 2] = packet[ihl]
        reply[ihl + 3] = packet[ihl + 1]
        reply[ihl + 4] = ((udpLen ushr 8) and 0xFF).toByte()
        reply[ihl + 5] = (udpLen and 0xFF).toByte()
        reply[ihl + 6] = 0; reply[ihl + 7] = 0
        System.arraycopy(dnsReply, 0, reply, ihl + 8, dnsReply.size)

        val udpSum = ipv6UdpChecksum(reply, ihl, udpLen)
        reply[ihl + 6] = ((udpSum ushr 8) and 0xFF).toByte()
        reply[ihl + 7] = (udpSum and 0xFF).toByte()
        output.write(reply)
    }

    private fun processDnsQuery(packet: ByteArray, offset: Int, len: Int): ByteArray? {
        val qName = parseDnsQName(packet, offset, offset + len)
        if (isBlocked(qName)) {
            val out = ByteArray(len)
            System.arraycopy(packet, offset, out, 0, len)
            val rd = out[2].toInt() and 0x01
            out[2] = (0x80 or rd).toByte()
            out[3] = 0x83.toByte() // RA=1, NXDOMAIN=3
            return out
        }
        val query = ByteArray(len)
        System.arraycopy(packet, offset, query, 0, len)
        return forwardUdpDns(query, UPSTREAM_PRIMARY) ?: forwardUdpDns(query, UPSTREAM_SECONDARY)
    }

    private fun isBlocked(qName: String): Boolean {
        val clean = qName.lowercase(Locale.US).trim().removeSuffix(".")
        if (clean.isEmpty()) return false
        if (NativeUrlFastGuard.matchesDomainSet(clean, blockedDomains)) return true
        return NativeUrlFastGuard.isHostBlocked(this, clean)
    }

    private fun parseDnsQName(buf: ByteArray, dnsBase: Int, maxLen: Int): String {
        val sb = StringBuilder()
        var pos = dnsBase + 12
        var jumps = 0
        while (pos < maxLen && jumps < 4) {
            val len = buf[pos].toInt() and 0xFF
            if (len == 0) break
            if ((len and 0xC0) == 0xC0) {
                if (pos + 1 >= maxLen) break
                val ptr = ((len and 0x3F) shl 8) or (buf[pos + 1].toInt() and 0xFF)
                val target = dnsBase + ptr
                if (target < dnsBase + 12 || target >= maxLen) break
                pos = target
                jumps++
                continue
            }
            if (pos + 1 + len > maxLen) break
            if (sb.isNotEmpty()) sb.append('.')
            for (i in 0 until len) sb.append((buf[pos + 1 + i].toInt() and 0xFF).toChar())
            pos += 1 + len
        }
        return sb.toString()
    }

    private fun forwardUdpDns(query: ByteArray, resolverIp: String): ByteArray? {
        return runCatching {
            DatagramSocket().use { sock ->
                protect(sock)
                sock.soTimeout = 2200
                sock.send(DatagramPacket(query, query.size, InetAddress.getByName(resolverIp), 53))
                val resp = ByteArray(2048)
                val pkt = DatagramPacket(resp, resp.size)
                sock.receive(pkt)
                resp.copyOf(pkt.length)
            }
        }.getOrNull()
    }

    private fun ipChecksum(buf: ByteArray, offset: Int, len: Int): Int {
        var sum = 0L
        var i = 0
        while (i < len) {
            val b1 = buf[offset + i].toInt() and 0xFF
            val b2 = if (i + 1 < len) buf[offset + i + 1].toInt() and 0xFF else 0
            sum += (b1 shl 8) or b2
            while ((sum ushr 16) != 0L) sum = (sum and 0xFFFF) + (sum ushr 16)
            i += 2
        }
        return (sum.inv() and 0xFFFF).toInt()
    }

    private fun ipv6UdpChecksum(pkt: ByteArray, udpOffset: Int, udpLen: Int): Int {
        var sum = 0L
        for (i in 8 until 40 step 2) {
            sum += ((pkt[i].toInt() and 0xFF) shl 8) or (pkt[i + 1].toInt() and 0xFF)
        }
        sum += 17L + udpLen.toLong()
        var i = 0
        while (i < udpLen) {
            val b1 = pkt[udpOffset + i].toInt() and 0xFF
            val b2 = if (i + 1 < udpLen) pkt[udpOffset + i + 1].toInt() and 0xFF else 0
            sum += (b1 shl 8) or b2
            i += 2
        }
        while ((sum ushr 16) != 0L) sum = (sum and 0xFFFF) + (sum ushr 16)
        val res = (sum.inv() and 0xFFFF).toInt()
        return if (res == 0) 0xFFFF else res
    }

    private fun stopShield() {
        running.set(false)
        IS_RUNNING.set(false)
        runCatching { workerThread?.interrupt() }
        workerThread = null
        runCatching { vpnInterface?.close() }
        vpnInterface = null
        stopSelf()
    }

    override fun onDestroy() {
        stopShield()
        super.onDestroy()
    }
}
