package com.nyxvion.decks.data.screen

data class NxFrameHeader(
    val frameId: Long,
    val width: Int,
    val height: Int,
    val flags: Int,
    val jpegOffset: Int,
    val jpegLength: Int
)

object NxFramePacket {
    const val HEADER_SIZE = 12
    private const val MAGIC_0: Byte = 0x4E // 'N'
    private const val MAGIC_1: Byte = 0x58 // 'X'

    fun parseHeader(bytes: ByteArray): NxFrameHeader? {
        if (bytes.size <= HEADER_SIZE) return null
        if (bytes[0] != MAGIC_0 || bytes[1] != MAGIC_1) return null

        val frameId =
            ((bytes[2].toLong() and 0xFFL) shl 24) or
                ((bytes[3].toLong() and 0xFFL) shl 16) or
                ((bytes[4].toLong() and 0xFFL) shl 8) or
                (bytes[5].toLong() and 0xFFL)

        val width = ((bytes[6].toInt() and 0xFF) shl 8) or (bytes[7].toInt() and 0xFF)
        val height = ((bytes[8].toInt() and 0xFF) shl 8) or (bytes[9].toInt() and 0xFF)
        val flags = ((bytes[10].toInt() and 0xFF) shl 8) or (bytes[11].toInt() and 0xFF)

        if (width <= 0 || height <= 0) return null

        return NxFrameHeader(
            frameId = frameId,
            width = width,
            height = height,
            flags = flags,
            jpegOffset = HEADER_SIZE,
            jpegLength = bytes.size - HEADER_SIZE
        )
    }
}
