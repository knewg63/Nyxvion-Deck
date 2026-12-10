"""Terminal UTF-8 half-block QR renderer and PNG QR generator for Nyxvion Decks."""

from __future__ import annotations

import io
import qrcode
from qrcode.constants import ERROR_CORRECT_M


def build_pairing_url(lan_ip: str, port: int, pair_token: str) -> str:
    """Build the mobile pairing URL encoded in the QR code."""
    return f"http://{lan_ip}:{port}/?pair={pair_token}"


def render_terminal_qr(data: str, border: int = 2) -> str:
    """Render a compact, high-contrast QR code using Unicode half-blocks.

    Pairs two vertical modules per terminal row (`▀`, `▄`, `█`, ` `) so the
    output remains square and reliably scannable in PowerShell and bash.
    """
    qr = qrcode.QRCode(
        version=None,
        error_correction=ERROR_CORRECT_M,
        box_size=1,
        border=border,
    )
    qr.add_data(data)
    qr.make(fit=True)
    matrix = qr.get_matrix()

    # Dark terminal background: True modules represent dark ink on light quiet-zone.
    # Invert so light background = space/block properly in dark terminals:
    # We render dark module = space (terminal bg) and light quiet zone = white block.
    height = len(matrix)
    width = len(matrix[0]) if height else 0
    lines: list[str] = []

    for y in range(0, height, 2):
        row_chars: list[str] = []
        top_row = matrix[y]
        bottom_row = matrix[y + 1] if (y + 1) < height else [False] * width
        for x in range(width):
            # In qrcode matrix: True = black module, False = white module.
            # On dark terminals, render white as '█' and black as ' '.
            top_white = not top_row[x]
            bot_white = not bottom_row[x]
            if top_white and bot_white:
                row_chars.append("█")
            elif top_white and not bot_white:
                row_chars.append("▀")
            elif not top_white and bot_white:
                row_chars.append("▄")
            else:
                row_chars.append(" ")
        lines.append("".join(row_chars))

    return "\n".join(lines)


def generate_qr_png_bytes(data: str, box_size: int = 10, border: int = 3) -> bytes:
    """Generate a PNG image of the QR code for desktop UI / browser display."""
    qr = qrcode.QRCode(
        version=None,
        error_correction=ERROR_CORRECT_M,
        box_size=box_size,
        border=border,
    )
    qr.add_data(data)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#0A0A0F", back_color="#FFFFFF")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()
