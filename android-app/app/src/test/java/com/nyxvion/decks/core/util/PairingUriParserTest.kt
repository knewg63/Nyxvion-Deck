package com.nyxvion.decks.core.util

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PairingUriParserTest {

    @Test
    fun parse_fullHttpsUrlWithPairQuery_returnsPairToken() {
        val parsed = PairingUriParser.parse("https://deck.nyxvion.com/?pair=abc123_XYZ-token99")
        assertEquals(ParsedPairInput.PairToken("abc123_XYZ-token99"), parsed)
    }

    @Test
    fun parse_urlEncodedPairToken_decodesToken() {
        val parsed = PairingUriParser.parse("https://deck.nyxvion.com/?foo=1&pair=tok%5F123%2Dabc")
        assertEquals(ParsedPairInput.PairToken("tok_123-abc"), parsed)
    }

    @Test
    fun parse_sixDigitPinWithWhitespace_returnsPin() {
        val parsed = PairingUriParser.parse("  048291 \n")
        assertEquals(ParsedPairInput.Pin("048291"), parsed)
    }

    @Test
    fun parse_rawToken_returnsPairToken() {
        val parsed = PairingUriParser.parse("abcdefghijklmnop123456")
        assertEquals(ParsedPairInput.PairToken("abcdefghijklmnop123456"), parsed)
    }

    @Test
    fun parse_invalidInputs_returnNull() {
        assertNull(PairingUriParser.parse(""))
        assertNull(PairingUriParser.parse("12345"))
        assertNull(PairingUriParser.parse("https://deck.nyxvion.com/"))
        assertNull(PairingUriParser.parse("not a valid pin!"))
    }
}
