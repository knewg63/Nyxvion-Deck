package com.nyxvion.decks.data.files

import com.nyxvion.decks.data.model.FileTransferProtocol
import org.junit.Assert.assertEquals
import org.junit.Test

class FileTransferSanitizerTest {

    @Test
    fun sanitizeFileName_stripsTraversalAndInvalidChars() {
        assertEquals("hello__.txt", FileTransferSanitizer.sanitizeFileName("../../evil/..\\hello*?.txt"))
        assertEquals("dosya.bin", FileTransferSanitizer.sanitizeFileName("..."))
        assertEquals("dosya.bin", FileTransferSanitizer.sanitizeFileName("   "))
        assertEquals("rapor_2026.pdf", FileTransferSanitizer.sanitizeFileName("rapor:2026.pdf"))
    }

    @Test
    fun calculateTotalChunks_matches48KbChunkSize() {
        val chunk = FileTransferProtocol.CHUNK_RAW_BYTES.toLong()
        assertEquals(0, FileTransferSanitizer.calculateTotalChunks(0L))
        assertEquals(1, FileTransferSanitizer.calculateTotalChunks(1L))
        assertEquals(1, FileTransferSanitizer.calculateTotalChunks(chunk))
        assertEquals(2, FileTransferSanitizer.calculateTotalChunks(chunk + 1L))
        assertEquals(1366, FileTransferSanitizer.calculateTotalChunks(FileTransferProtocol.MAX_TRANSFER_BYTES))
    }
}
