package app.checkfirst.shield.native

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.pdf.PdfDocument
import app.checkfirst.shield.core.domain.DeadlineRecord
import app.checkfirst.shield.core.domain.DocumentRecord
import app.checkfirst.shield.core.engines.ActionDraftEngine
import app.checkfirst.shield.core.engines.CsvExportEngine
import app.checkfirst.shield.core.utils.Formatters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * Native offline Claim Packet PDF & Accountant ZIP bundle exporter.
 * Uses Android's built-in PdfDocument and java.util.zip.ZipOutputStream (zero new deps).
 */
object ClaimBundleExporter {
    private const val PAGE_WIDTH = 595 // A4 @ 72 dpi
    private const val PAGE_HEIGHT = 842
    private const val MARGIN = 40f
    private const val CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2

    suspend fun shareClaimPdf(
        context: Context,
        docs: List<DocumentRecord>,
        deadlines: List<DeadlineRecord>,
    ) {
        MediaAndApkBridge.shareCacheFileWithWriter(
            context = context,
            fileName = "checkfirst_claim_packet.pdf",
            mimeType = "application/pdf",
        ) { target ->
            withContext(Dispatchers.Default) {
                writeClaimPdf(target, docs, deadlines)
            }
        }
    }

    suspend fun shareAccountantZip(
        context: Context,
        docs: List<DocumentRecord>,
        deadlines: List<DeadlineRecord>,
    ) {
        MediaAndApkBridge.shareCacheFileWithWriter(
            context = context,
            fileName = "checkfirst_accountant_bundle.zip",
            mimeType = "application/zip",
        ) { target ->
            withContext(Dispatchers.IO) {
                writeAccountantZip(target, docs, deadlines)
            }
        }
    }

    internal fun writeClaimPdf(
        target: File,
        docs: List<DocumentRecord>,
        deadlines: List<DeadlineRecord>,
    ) {
        val pdf = PdfDocument()
        val titlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#0F172A")
            textSize = 18f
            isFakeBoldText = true
        }
        val headingPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#0F172A")
            textSize = 12f
            isFakeBoldText = true
        }
        val bodyPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#334155")
            textSize = 10f
        }
        val mutedPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#64748B")
            textSize = 9f
        }
        val linePaint = Paint().apply {
            color = Color.parseColor("#CBD5E1")
            strokeWidth = 1f
        }

        var pageNum = 1
        var page = pdf.startPage(PdfDocument.PageInfo.Builder(PAGE_WIDTH, PAGE_HEIGHT, pageNum).create())
        var canvas: Canvas = page.canvas
        var y = MARGIN + 12f

        fun newPageIfNeeded(needed: Float) {
            if (y + needed <= PAGE_HEIGHT - MARGIN) return
            pdf.finishPage(page)
            pageNum++
            page = pdf.startPage(PdfDocument.PageInfo.Builder(PAGE_WIDTH, PAGE_HEIGHT, pageNum).create())
            canvas = page.canvas
            y = MARGIN + 12f
        }

        fun drawWrapped(text: String, paint: Paint, lineHeight: Float) {
            val clean = text.replace("\r", "").trim()
            if (clean.isEmpty()) return
            for (rawLine in clean.lines()) {
                var idx = 0
                val trimmed = rawLine.trim()
                if (trimmed.isEmpty()) {
                    y += lineHeight * 0.5f
                    continue
                }
                while (idx < trimmed.length) {
                    val count = paint.breakText(trimmed, idx, trimmed.length, true, CONTENT_WIDTH, null).coerceAtLeast(1)
                    newPageIfNeeded(lineHeight)
                    canvas.drawText(trimmed.substring(idx, idx + count), MARGIN, y, paint)
                    y += lineHeight
                    idx += count
                }
            }
        }

        canvas.drawText("CheckFirst Claim & Tax Packet", MARGIN, y, titlePaint)
        y += 18f
        canvas.drawText(
            "Generated ${Formatters.formatShortDate(Formatters.nowUtcIso())} · ${docs.size} document(s) · ${deadlines.size} linked deadline(s)",
            MARGIN,
            y,
            mutedPaint,
        )
        y += 14f

        val totalsByCur = docs
            .filter { (it.amountMinor ?: 0L) > 0L }
            .groupBy { it.currency.uppercase() }
            .map { (cur, list) -> Formatters.formatMinorCurrency(list.sumOf { it.amountMinor ?: 0L }, cur) }
        if (totalsByCur.isNotEmpty()) {
            canvas.drawText("Totals: ${totalsByCur.joinToString(" · ")}", MARGIN, y, headingPaint)
            y += 14f
        }
        canvas.drawLine(MARGIN, y, PAGE_WIDTH - MARGIN, y, linePaint)
        y += 16f

        docs.forEachIndexed { index, doc ->
            newPageIfNeeded(48f)
            val amt = doc.amountMinor?.let { Formatters.formatMinorCurrency(it, doc.currency) } ?: "—"
            val date = Formatters.formatShortDate(doc.docDateUtc ?: doc.createdAtUtc)
            canvas.drawText("${index + 1}. ${doc.title.take(64)}", MARGIN, y, headingPaint)
            y += 13f
            canvas.drawText(
                "${doc.docType.label} · ${doc.merchant ?: "No merchant"} · $date · $amt",
                MARGIN,
                y,
                mutedPaint,
            )
            y += 12f
            if (doc.tags.isNotEmpty()) {
                canvas.drawText("Tags: ${doc.tags.joinToString(", ")}", MARGIN, y, mutedPaint)
                y += 12f
            }
            drawWrapped(doc.rawText.take(1_200), bodyPaint, 12f)
            y += 8f
            newPageIfNeeded(8f)
            canvas.drawLine(MARGIN, y, PAGE_WIDTH - MARGIN, y, linePaint)
            y += 14f
        }

        pdf.finishPage(page)
        FileOutputStream(target).use { out -> pdf.writeTo(out) }
        pdf.close()
    }

    internal fun writeAccountantZip(
        target: File,
        docs: List<DocumentRecord>,
        deadlines: List<DeadlineRecord>,
    ) {
        val csv = CsvExportEngine.buildCsv(docs)
        val html = ActionDraftEngine.buildHtmlClaimPacket(docs, deadlines)
        ZipOutputStream(FileOutputStream(target).buffered()).use { zos ->
            zos.putNextEntry(ZipEntry("vault_ledger.csv"))
            zos.write(csv.toByteArray(Charsets.UTF_8))
            zos.closeEntry()

            zos.putNextEntry(ZipEntry("claim_packet.html"))
            zos.write(html.toByteArray(Charsets.UTF_8))
            zos.closeEntry()

            val seenNames = HashSet<String>()
            docs.forEach { doc ->
                val preview = doc.previewPath?.let { File(it) }
                if (preview != null && preview.isFile && preview.length() in 1L..(10L * 1024L * 1024L)) {
                    val safe = MediaAndApkBridge.sanitizeShareFileName("${doc.id.take(8)}_${preview.name}")
                    if (seenNames.add(safe)) {
                        zos.putNextEntry(ZipEntry("previews/$safe"))
                        preview.inputStream().use { it.copyTo(zos) }
                        zos.closeEntry()
                    }
                }
            }
        }
    }
}
