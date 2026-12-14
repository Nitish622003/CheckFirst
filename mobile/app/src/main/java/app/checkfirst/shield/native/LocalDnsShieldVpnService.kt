package app.checkfirst.shield.native

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import app.checkfirst.shield.MainActivity
import app.checkfirst.shield.core.utils.DiagnosticCategory
import app.checkfirst.shield.core.utils.DiagnosticLog
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URL
import javax.net.ssl.SSLSocketFactory
import java.util.Collections
import java.util.Locale
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

class LocalDnsShieldVpnService : VpnService() {
    companion object {
        const val ACTION_START = "app.checkfirst.shield.START_DNS"
        const val ACTION_STOP = "app.checkfirst.shield.STOP_DNS"
        const val EXTRA_DOMAINS = "blocked_domains"
        private const val TAG = "CheckFirstDnsVpn"
        private const val CHANNEL_ID = "checkfirst_dns_shield"
        private const val NOTIF_ID = 4102
        private const val UPSTREAM_PRIMARY = "1.1.1.2"
        private const val UPSTREAM_SECONDARY = "9.9.9.9"
        // Encrypted forwarding (audit P3-11): DoH (RFC 8484) first via a
        // protect()ed tunnel socket pinned to the resolver IP (SNI/hostname
        // verification stays bound to the public hostname); plain UDP to the
        // malware-blocking upstreams remains as fallback. Response transaction
        // IDs are verified on both paths.
        private const val DOH_PRIMARY_URL = "https://cloudflare-dns.com/dns-query"
        private const val DOH_PRIMARY_IP = "1.1.1.1"
        private const val DOH_SECONDARY_URL = "https://dns.quad9.net/dns-query"
        private const val DOH_SECONDARY_IP = "9.9.9.9"
        private const val MAX_DOH_RESPONSE_BYTES = 8192

        val IS_RUNNING = AtomicBoolean(false)
    }

    private val running = AtomicBoolean(false)
    @Volatile
    private var blockedDomains: Set<String> = emptySet()
    private val outputLock = Any()
    private var vpnInterface: ParcelFileDescriptor? = null
    private var workerThread: Thread? = null
    private var dnsExecutor: ExecutorService? = null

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
        blockedDomains = Collections.unmodifiableSet(merged)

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

        startForeground(NOTIF_ID, buildForegroundNotification())
        dnsExecutor = Executors.newFixedThreadPool(4)
        running.set(true)
        IS_RUNNING.set(true)
        workerThread = Thread(::runDnsLoop, "CheckFirst-DNS-Loop").apply { start() }
    }

    private fun buildForegroundNotification(): Notification {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(NOTIFICATION_SERVICE) as? NotificationManager
            nm?.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "CheckFirst DNS Shield", NotificationManager.IMPORTANCE_LOW)
            )
        }
        val pi = PendingIntent.getActivity(
            this,
            92,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(app.checkfirst.shield.R.drawable.ic_tile_shield)
            .setContentTitle("CheckFirst DNS Shield Active")
            .setContentText("Filtering scam domains locally with loopback VPN")
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(pi)
            .build()
    }

    private fun runDnsLoop() {
        val pfd = vpnInterface ?: return
        val input = FileInputStream(pfd.fileDescriptor)
        val output = FileOutputStream(pfd.fileDescriptor)
        val buf = ByteArray(2048)

        try {
            while (running.get()) {
                val len = input.read(buf)
                if (len <= 0) {
                    if (len < 0) break
                    continue
                }
                val ipVer = (buf[0].toInt() ushr 4) and 0x0F
                if ((ipVer == 4 && len >= 28) || (ipVer == 6 && len >= 48)) {
                    val copy = buf.copyOf(len)
                    val exec = dnsExecutor
                    if (exec != null && !exec.isShutdown) {
                        exec.execute {
                            runCatching {
                                if (ipVer == 4) handleIpv4Dns(copy, len, output) else handleIpv6Dns(copy, len, output)
                            }
                        }
                    }
                }
            }
        } catch (e: Exception) {
            if (running.get()) {
                Log.w(TAG, "DNS loop ended", e)
                DiagnosticLog.record(DiagnosticCategory.DOH_FAILED, "vpn_loop_error")
            }
        } finally {
            runCatching { input.close() }
            runCatching { output.close() }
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
        synchronized(outputLock) { output.write(reply) }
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
        // Encrypted first, UDP fallback (audit P3-11).
        return forwardDohDns(query, DOH_PRIMARY_URL, DOH_PRIMARY_IP)
            ?: forwardDohDns(query, DOH_SECONDARY_URL, DOH_SECONDARY_IP)
            ?: forwardUdpDns(query, UPSTREAM_PRIMARY)
            ?: forwardUdpDns(query, UPSTREAM_SECONDARY)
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

    private fun dnsTxId(packet: ByteArray): Int =
        ((packet[0].toInt() and 0xFF) shl 8) or (packet[1].toInt() and 0xFF)

    private fun forwardUdpDns(query: ByteArray, resolverIp: String): ByteArray? {
        if (query.size < 2) return null
        val txId = dnsTxId(query)
        return runCatching {
            DatagramSocket().use { sock ->
                if (!protect(sock)) return@use null
                sock.soTimeout = 2200
                sock.send(DatagramPacket(query, query.size, InetAddress.getByName(resolverIp), 53))
                val resp = ByteArray(1400)
                val pkt = DatagramPacket(resp, resp.size)
                sock.receive(pkt)
                val bytes = resp.copyOf(pkt.length)
                if (HttpDnsParser.isPlausibleDnsResponse(bytes, txId)) bytes else null
            }
        }.getOrNull()
    }

    /**
     * DoH POST (RFC 8484) over a `protect()`ed socket pre-bound to the
     * resolver IP, so the TLS connection never loops through our own VPN.
     * Hostname/SNI verification stays bound to [dohUrl]'s public hostname.
     */
    private fun forwardDohDns(query: ByteArray, dohUrl: String, resolverIp: String): ByteArray? {
        if (query.size < 2) return null
        val txId = dnsTxId(query)
        return runCatching {
            val host = URL(dohUrl).host
            val ipAddr = InetAddress.getByName(resolverIp)
            val socket = Socket()
            var ssl: javax.net.ssl.SSLSocket? = null
            try {
                if (!protect(socket)) return@runCatching null
                socket.connect(InetSocketAddress(ipAddr, 443), 2200)
                socket.soTimeout = 2200
                ssl = (SSLSocketFactory.getDefault() as SSLSocketFactory)
                    .createSocket(socket, host, 443, true) as javax.net.ssl.SSLSocket
                ssl.soTimeout = 2200
                ssl.startHandshake()
                val cert = ssl.session.peerCertificates.firstOrNull() as? java.security.cert.X509Certificate
                    ?: run {
                        app.checkfirst.shield.core.utils.DiagnosticLog.record(
                            app.checkfirst.shield.core.utils.DiagnosticCategory.DOH_FAILED,
                            "no_peer_cert",
                        )
                        return@runCatching null
                    }
                val sanDns = cert.subjectAlternativeNames
                    ?.mapNotNull { entry ->
                        if (entry.size >= 2 && (entry[0] as? Int) == 2) entry[1]?.toString() else null
                    }.orEmpty()
                val cn = cert.subjectX500Principal.name
                    .split(',')
                    .map { it.trim() }
                    .firstOrNull { it.startsWith("CN=", ignoreCase = true) }
                    ?.substringAfter('=')
                if (!certHostnameMatches(host, sanDns, cn)) return@runCatching null
                // NOTE: never close the cipher streams here — closing the output
                // stream closes the socket. Content-Length + Connection: close
                // delimit the exchange; read bounded until close or timeout.
                ssl.outputStream.apply {
                    val body = buildString {
                        append("POST /dns-query HTTP/1.1\r\n")
                        append("Host: ").append(host).append("\r\n")
                        append("Content-Type: application/dns-message\r\n")
                        append("Accept: application/dns-message\r\n")
                        append("Content-Length: ").append(query.size).append("\r\n")
                        append("Connection: close\r\n\r\n")
                    }
                    write(body.toByteArray(Charsets.US_ASCII))
                    write(query)
                    flush()
                }
                val deadlineNs = System.nanoTime() + 4_000_000_000L
                val raw = HttpDnsParser.readBounded(ssl.inputStream, 8192, deadlineNs) ?: return@runCatching null
                val bytes = HttpDnsParser.extractHttpBody(raw, 4096) ?: return@runCatching null
                if (HttpDnsParser.isPlausibleDnsResponse(bytes, txId)) bytes else null
            } finally {
                runCatching { ssl?.close() }
                runCatching { socket.close() }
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
        runCatching { dnsExecutor?.shutdownNow() }
        dnsExecutor = null
        val t = workerThread
        workerThread = null
        runCatching { t?.interrupt() }
        runCatching { vpnInterface?.close() }
        vpnInterface = null
        runCatching { t?.join(500) }
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        stopShield()
        super.onDestroy()
    }
}

internal object HttpDnsParser {
    fun isPlausibleDnsResponse(packet: ByteArray, expectedTxId: Int): Boolean {
        if (packet.size < 12) return false
        val txId = ((packet[0].toInt() and 0xFF) shl 8) or (packet[1].toInt() and 0xFF)
        val isResponse = (packet[2].toInt() and 0x80) != 0
        return isResponse && txId == expectedTxId
    }

    fun readBounded(
        input: java.io.InputStream,
        maxBytes: Int,
        deadlineNs: Long = Long.MAX_VALUE,
    ): ByteArray? {
        val out = java.io.ByteArrayOutputStream()
        val buf = ByteArray(1024)
        while (true) {
            if (System.nanoTime() > deadlineNs) return null
            val n = input.read(buf)
            if (n < 0) break
            if (out.size() + n > maxBytes) return null
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }

    fun decodeChunkedBody(body: ByteArray, maxBytes: Int): ByteArray? {
        val out = java.io.ByteArrayOutputStream()
        var pos = 0
        val crlf = byteArrayOf(13, 10)
        while (pos <= body.size) {
            val lineEnd = indexOf(body, crlf, pos)
            if (lineEnd < 0) return null
            val sizeText = String(body, pos, lineEnd - pos, Charsets.US_ASCII)
                .substringBefore(';').trim()
            val size = sizeText.toIntOrNull(16) ?: return null
            if (size < 0 || out.size() + size > maxBytes) return null
            val dataStart = lineEnd + 2
            if (size == 0) return out.toByteArray()
            val dataEnd = dataStart + size
            if (dataEnd + 2 > body.size) return null
            if (body[dataEnd] != 13.toByte() || body[dataEnd + 1] != 10.toByte()) return null
            out.write(body, dataStart, size)
            pos = dataEnd + 2
        }
        return null
    }

    fun extractHttpBody(raw: ByteArray, maxBytes: Int): ByteArray? {
        val sep = indexOf(raw, byteArrayOf(13, 10, 13, 10), 0)
        if (sep < 0) return null
        val header = String(raw, 0, sep, Charsets.US_ASCII)
        if (!header.startsWith("HTTP/1.1 200") && !header.startsWith("HTTP/1.0 200")) return null
        val headers = header.lowercase(java.util.Locale.US)
        val bodyStart = sep + 4
        val body = raw.copyOfRange(bodyStart, raw.size)
        if (headers.contains("transfer-encoding: chunked")) {
            return decodeChunkedBody(body, maxBytes)
        }
        val lengthLine = headers.lineSequence()
            .firstOrNull { it.startsWith("content-length:") }
            ?: return body.takeIf { it.size <= maxBytes }
        val declared = lengthLine.substringAfter(':').trim().toIntOrNull() ?: return null
        if (declared < 0 || declared > maxBytes || body.size < declared) return null
        return body.copyOf(declared)
    }

    private fun indexOf(haystack: ByteArray, needle: ByteArray, fromIndex: Int): Int {
        if (needle.isEmpty() || haystack.size < needle.size) return -1
        val start = fromIndex.coerceAtLeast(0)
        outer@ for (i in start..haystack.size - needle.size) {
            for (j in needle.indices) {
                if (haystack[i + j] != needle[j]) continue@outer
            }
            return i
        }
        return -1
    }
}
