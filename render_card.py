"""
One protein. Draws one card, then exits.

Deliberately dumb: every decision arrives as an argument and none is made here.
A cell decides; a protein does. Keeping that line sharp is what lets the same
renderer serve twelve different cells without any of them sharing state.

Renders offscreen, so it works on a locked machine and needs no display.

  python render_card.py --out x.png --w 1280 --h 720 --kind hero
                        --title ChuuWrite --sub "$14, once" --note "..."
"""
import argparse
import os
import sys

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
# Offscreen Qt on Windows does not inherit the desktop's font path, and the
# failure mode is silent: it substitutes, renders a grid of empty boxes, and
# saves a perfectly valid PNG of nothing. Use WINDIR if the caller did not set it.
if "QT_QPA_FONTDIR" not in os.environ:
    windir = os.environ.get("WINDIR")
    if windir:
        os.environ["QT_QPA_FONTDIR"] = os.path.join(windir, "Fonts")

from PySide6.QtCore import Qt, QRect  # noqa: E402
from PySide6.QtGui import QColor, QFont, QFontInfo, QImage, QPainter, QPen  # noqa: E402

# The brand, lifted from site/styles.css. Same values as the apps use, because
# a cover that does not look like the product is a lie told in advance.
PAPER = QColor("#f7d6e8")
CHROME = QColor("#f4eef1")
FIELD = QColor("#fffafc")
INK = QColor("#241a20")
ACCENT = QColor("#ff4d2e")
HALO = QColor("#ffd84a")

SKINS = {
    "hero": (PAPER, INK, ACCENT),
    "promise": (INK, FIELD, HALO),
    "what": (CHROME, INK, ACCENT),
}


def fit(painter, rect, text, family, start, weight, minimum=14):
    """Shrink until it fits. A cover with clipped words is a broken cover."""
    size = start
    while size > minimum:
        painter.setFont(QFont(family, size, weight))
        need = painter.boundingRect(rect, Qt.TextWordWrap | Qt.AlignLeft, text)
        if need.height() <= rect.height() and need.width() <= rect.width():
            break
        size -= 2
    painter.setFont(QFont(family, size, weight))
    return size


def require_font(family):
    """
    Refuse to draw rather than draw nothing.

    Qt substitutes a missing family silently and the result is a grid of empty
    boxes in a valid PNG -- a file that passes every check about size, format
    and byte count while containing no words at all. The protein has to catch
    this, because from outside the image looks exactly like success.
    """
    got = QFontInfo(QFont(family, 24)).family()
    if got.lower() != family.lower():
        print(f"font {family} unavailable; Qt substituted {got}", file=sys.stderr)
        sys.exit(3)


def draw(path, w, h, kind, title, sub, note):
    require_font("Georgia")
    bg, fg, mark = SKINS.get(kind, SKINS["what"])
    img = QImage(w, h, QImage.Format_RGB32)
    img.fill(bg)

    p = QPainter(img)
    p.setRenderHint(QPainter.Antialiasing)
    p.setRenderHint(QPainter.TextAntialiasing)

    pad = int(min(w, h) * 0.09)
    inner = QRect(pad, pad, w - pad * 2, h - pad * 2)

    # A single accent rule, top left. Enough to be recognisable as a set at
    # thumbnail size, which is the only size anyone will actually see it at.
    p.fillRect(QRect(pad, pad, int(w * 0.16), max(4, int(h * 0.012))), mark)

    body = QRect(inner.left(), inner.top() + int(h * 0.10), inner.width(), int(inner.height() * 0.52))
    p.setPen(QPen(fg))
    fit(p, body, title, "Georgia", int(h * 0.13), QFont.DemiBold, minimum=18)
    p.drawText(body, Qt.TextWordWrap | Qt.AlignLeft | Qt.AlignTop, title)

    if sub:
        row = QRect(inner.left(), inner.bottom() - int(h * 0.20), inner.width(), int(h * 0.10))
        p.setPen(QPen(mark if kind != "promise" else HALO))
        fit(p, row, sub, "Georgia", int(h * 0.055), QFont.Normal, minimum=14)
        p.drawText(row, Qt.AlignLeft | Qt.AlignVCenter, sub)

    if note:
        row = QRect(inner.left(), inner.bottom() - int(h * 0.09), inner.width(), int(h * 0.09))
        c = QColor(fg)
        c.setAlpha(150)
        p.setPen(QPen(c))
        p.setFont(QFont("Georgia", max(11, int(h * 0.030))))
        p.drawText(row, Qt.AlignLeft | Qt.AlignVCenter, note)

    p.end()

    if not img.save(path, "PNG"):
        # Say it failed rather than exiting 0 with no file. The cell's checkpoint
        # would catch this anyway; a protein that lies still makes the report worse.
        print(f"could not write {path}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--w", type=int, default=1280)
    ap.add_argument("--h", type=int, default=720)
    ap.add_argument("--kind", default="what")
    ap.add_argument("--title", required=True)
    ap.add_argument("--sub", default="")
    ap.add_argument("--note", default="")
    a = ap.parse_args()

    from PySide6.QtWidgets import QApplication

    QApplication([])
    sys.exit(draw(a.out, a.w, a.h, a.kind, a.title, a.sub, a.note))
