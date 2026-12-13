package com.nyxvion.decks.data.screen

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class NxFramePacketTest {

    @Test
    fun parseHeader_validBigEndianPacket_extractsAllFields() {
        val jpegPayload = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 0xFF.toByte(), 0xD9.toByte())
        val packet = ByteArray(12 + jpegPayload.size)
        // Magic "NX"
        packet[0] = 'N'.code.toByte()
        packet[1] = 'X'.code.toByte()
        // frameId = 0x01020304 = 16909060
        packet[2] = 0x01
        packet[3] = 0x02
        packet[4] = 0x03
        packet[5] = 0x04
        // width = 1280 (0x0500)
        packet[6] = 0x05
        packet[7] = 0x00
        // height = 720 (0x02D0)
        packet[8] = 0x02
        packet[9] = 0xD0.toByte()
        // flags = 0
        packet[10] = 0x00
        packet[11] = 0x00
        System.arraycopy(jpegPayload, 0, packet, 12, jpegPayload.size)

        val header = NxFramePacket.parseHeader(packet)
        assertNotNull(header)
        assertEquals(16909060L, header!!.frameId)
        assertEquals(1280, header.width)
        assertEquals(720, header.height)
        assertEquals(0, header.flags)
        assertEquals(12, header.jpegOffset)
        assertEquals(4, header.jpegLength)
    }

    @Test
    fun parseHeader_unsignedWidthAndUint32FrameId_handlesHighBit() {
        val packet = ByteArray(16)
        packet[0] = 0x4E
        packet[1] = 0x58
        // frameId = 0x80000001 = 2147483649
        packet[2] = 0x80.toByte()
        packet[3] = 0x00
        packet[4] = 0x00
        packet[5] = 0x01
        // width = 3840 (0x0F00), height = 2160 (0x0870)
        packet[6] = 0x0F
        packet[7] = 0x00
        packet[8] = 0x08
        packet[9] = 0x70
        packet[10] = 0x00
        packet[11] = 0x01

        val header = NxFramePacket.parseHeader(packet)
        assertNotNull(header)
        assertEquals(2147483649L, header!!.frameId)
        assertEquals(3840, header.width)
        assertEquals(2160, header.height)
        assertEquals(1, header.flags)
    }

    @Test
    fun parseHeader_invalidMagicOrTooShort_returnsNull() {
        assertNull(NxFramePacket.parseHeader(ByteArray(12)))
        assertNull(NxFramePacket.parseHeader(byteArrayOf('N'.code.toByte(), 'Y'.code.toByte(), 0, 0, 0, 1, 5, 0, 2, 0, 0, 0, 1)))
        assertNull(NxFramePacket.parseHeader(byteArrayOf('N'.code.toByte(), 'X'.code.toByte(), 0, 0, 0, 1, 0, 0, 2, 0, 0, 0, 1)))
    }
}
