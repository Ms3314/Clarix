"""Clarix emails: one themed layout (light, with a sage mosaic header) and one sender (SMTP, else Resend, else console).

Email clients ignore stylesheets and most CSS, so the layout is tables with inline styles. The mosaic is table
cells, not an image, so it shows even when images are blocked.

Dark mode: the `prefers-color-scheme` block is honoured by Apple Mail and a few others. Gmail ignores it and may
recolour the message itself, so the light colours avoid anything that breaks when inverted.
"""
import os
from html import escape

import httpx

_FONT = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
_BG, _CARD, _BORDER = "#f4f1ee", "#ffffff", "#e8e4e0"
_TEXT, _MUTED, _SAGE = "#1c1b1a", "#6b6a68", "#4a7c59"

_TILES = ("#2f5239", "#4a7c59", "#6a9a78", "#86bb95", "#b7d6bf", "#dcebdf")
_TILE_PX = 28
# Hand-placed tile indices, so it reads as a mosaic and not a checkerboard.
_PATTERN = (
    "1305240153402",
    "4250135420135",
    "5435421354254",
)

_DARK_CSS = """
:root { color-scheme: light dark; supported-color-schemes: light dark; }
@media (prefers-color-scheme: dark) {
  .bg { background: #161513 !important; }
  .card { background: #1f1d1b !important; border-color: #34312d !important; }
  .ink { color: #ece8e3 !important; }
  .muted { color: #a09b94 !important; }
  .rule { border-color: #34312d !important; }
  .link { color: #86bb95 !important; }
}
"""


def _mosaic() -> str:
    rows = []
    for line in _PATTERN:
        cells = "".join(
            f'<td height="{_TILE_PX}" bgcolor="{color}" style="height:{_TILE_PX}px;background:{color};font-size:0;line-height:0;">&nbsp;</td>'
            for color in (_TILES[int(n)] for n in line)
        )
        rows.append(f"<tr>{cells}</tr>")
    return ('<table role="presentation" aria-hidden="true" width="100%" cellpadding="0" cellspacing="0" '
            f'style="table-layout:fixed;border-collapse:collapse;">{"".join(rows)}</table>')


def render(*, heading: str, intro: str, button: str, link: str, note: str, footer: str) -> tuple[str, str]:
    """Returns (plain text, HTML) for a message with one call to action."""
    text = f"{heading}\n\n{intro}\n\n{button}: {link}\n\n{note}\n\n{footer}\n"
    h, i, b, n, f, url = (escape(v) for v in (heading, intro, button, note, footer, link))
    html = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>{h}</title>
<style>{_DARK_CSS}</style>
</head>
<body class="bg" style="margin:0;padding:0;background:{_BG};">
<div style="display:none;max-height:0;overflow:hidden;">{i}</div>
<table role="presentation" class="bg" width="100%" cellpadding="0" cellspacing="0" bgcolor="{_BG}" style="background:{_BG};">
<tr><td align="center" style="padding:32px 16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;">
    <tr><td class="card" bgcolor="{_CARD}" style="background:{_CARD};border:1px solid {_BORDER};border-radius:16px;overflow:hidden;">
      {_mosaic()}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="padding:28px 32px 32px;font-family:{_FONT};">
        <p class="link" style="margin:0 0 24px;font-size:18px;font-weight:700;letter-spacing:-0.02em;color:{_SAGE};">Clarix</p>
        <h1 class="ink" style="margin:0 0 14px;font-size:24px;line-height:1.3;font-weight:600;letter-spacing:-0.02em;color:{_TEXT};">{h}</h1>
        <p class="ink" style="margin:0 0 28px;font-size:15px;line-height:1.65;color:{_TEXT};">{i}</p>
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td bgcolor="{_SAGE}" style="background:{_SAGE};border-radius:10px;">
            <a href="{url}" style="display:inline-block;padding:14px 28px;font-family:{_FONT};font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;">{b}</a>
          </td>
        </tr></table>
        <p class="muted" style="margin:24px 0 0;font-size:13px;line-height:1.6;color:{_MUTED};">{n}</p>
        <div class="rule" style="border-top:1px solid {_BORDER};margin:24px 0 16px;"></div>
        <p class="muted" style="margin:0;font-size:12px;line-height:1.6;color:{_MUTED};">Button not working? Copy this link into your browser:<br>
          <a class="link" href="{url}" style="color:{_SAGE};word-break:break-all;">{url}</a></p>
      </td></tr></table>
    </td></tr>
    <tr><td class="muted" style="padding:20px 4px 0;font-family:{_FONT};font-size:12px;line-height:1.6;color:{_MUTED};">{f}</td></tr>
  </table>
</td></tr>
</table>
</body>
</html>"""
    return text, html


def _send_via_smtp(to_email: str, subject: str, text: str, html: str) -> None:
    """Plain SMTP, e.g. a Gmail account with an app password: no domain needed."""
    import smtplib
    from email.message import EmailMessage

    user = os.getenv("SMTP_USER")
    message = EmailMessage()
    message["From"] = os.getenv("EMAIL_FROM") or f"Clarix <{user}>"
    message["To"] = to_email
    message["Subject"] = subject
    message.set_content(text)
    message.add_alternative(html, subtype="html")
    with smtplib.SMTP(os.getenv("SMTP_HOST", "smtp.gmail.com"), int(os.getenv("SMTP_PORT", "587")), timeout=15) as server:
        server.starttls()
        server.login(user, os.getenv("SMTP_PASSWORD", ""))
        server.send_message(message)


def send(to_email: str, subject: str, text: str, html: str, *, what: str, link: str) -> None:
    """Never raises: callers answer the same way whether or not the mail went out."""
    if os.getenv("SMTP_USER"):
        try:
            _send_via_smtp(to_email, subject, text, html)
        except Exception as e:
            print(f"[Email] Could not send the {what} over SMTP: {e}")
        return
    api_key = os.getenv("RESEND_API_KEY")
    if not api_key:
        # Local development only: show the link in the server console. Never on Vercel.
        if not os.getenv("VERCEL"):
            print(f"[Email] {what} for {to_email}: {link}")
        else:
            print(f"[Email] No email provider is configured; {what} not sent")
        return
    try:
        response = httpx.post(
            "https://api.resend.com/emails",
            headers={"Authorization": f"Bearer {api_key}"},
            json={"from": os.getenv("EMAIL_FROM", "Clarix <onboarding@resend.dev>"), "to": [to_email],
                  "subject": subject, "text": text, "html": html},
            timeout=15.0,
        )
        if response.status_code >= 400:
            # Resend explains the problem in the body, e.g. testing senders may only mail the account owner.
            print(f"[Email] Resend refused the {what} ({response.status_code}): {response.text}")
    except Exception as e:
        print(f"[Email] Could not send the {what}: {e}")
