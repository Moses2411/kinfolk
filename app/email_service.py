"""Outbound email helpers.

Production sends through SMTP (``EMAIL_BACKEND=smtp`` plus ``SMTP_*``).
Development defaults to the ``console`` backend, which logs the full message
so password-reset links are still usable without any mail infrastructure.
"""

from __future__ import annotations

import html
import logging
import smtplib
import ssl
from email.message import EmailMessage

from fastapi import Request

from app.config import get_settings

logger = logging.getLogger("kinfolk.email")
settings = get_settings()


def public_base_url(request: Request | None = None) -> str:
    """Canonical public origin for links that leave the app (emails, invites)."""

    if settings.public_base_url:
        return settings.public_base_url
    if request is not None:
        return str(request.base_url).rstrip("/")
    return "http://localhost:8000"


def build_public_url(request: Request | None, path: str) -> str:
    if not path.startswith("/"):
        path = "/" + path
    return f"{public_base_url(request)}{path}"


def send_email(
    to_email: str,
    subject: str,
    text_body: str,
    html_body: str | None = None,
) -> None:
    """Deliver an email through SMTP, or log it when SMTP is not configured."""

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = settings.email_from
    message["To"] = to_email
    message.set_content(text_body)
    if html_body:
        message.add_alternative(html_body, subtype="html")

    if not settings.smtp_configured:
        logger.warning(
            "Email backend is in console mode (EMAIL_BACKEND=%s). "
            "Printing message instead of sending it.\n"
            "To: %s\nSubject: %s\n\n%s",
            settings.email_backend,
            to_email,
            subject,
            text_body,
        )
        return

    try:
        context = ssl.create_default_context()
        if settings.smtp_use_ssl:
            with smtplib.SMTP_SSL(
                settings.smtp_host, settings.smtp_port, timeout=15, context=context
            ) as server:
                if settings.smtp_username:
                    server.login(settings.smtp_username, settings.smtp_password)
                server.send_message(message)
        else:
            with smtplib.SMTP(
                settings.smtp_host, settings.smtp_port, timeout=15
            ) as server:
                server.ehlo()
                if settings.smtp_use_tls:
                    server.starttls(context=context)
                    server.ehlo()
                if settings.smtp_username:
                    server.login(settings.smtp_username, settings.smtp_password)
                server.send_message(message)
    except Exception:  # pragma: no cover - network/SMTP failures
        # Never surface delivery failures to the requester; the generic
        # "check your inbox" response stays the same either way.
        logger.exception("Could not deliver email to %s via SMTP", to_email)


def send_password_reset_email(to_email: str, full_name: str, reset_url: str) -> None:
    minutes = settings.password_reset_expire_minutes
    subject = "Reset your KinFolk password"
    text_body = (
        f"Hello {full_name},\n\n"
        "We received a request to reset the password for your KinFolk account.\n"
        f"Open this link within {minutes} minutes to choose a new one:\n\n"
        f"{reset_url}\n\n"
        "The link can be used once. If you did not ask for a reset, you can "
        "safely ignore this email — your current password will keep working.\n\n"
        "— The KinFolk keepers\n"
    )
    safe_name = html.escape(full_name)
    safe_url = html.escape(reset_url, quote=True)
    html_body = f"""\
<!doctype html>
<html lang="en">
  <body style="margin:0;padding:32px 16px;background:#f6f3ec;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#1e1c19;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:16px;border:1px solid #e6e0d4;">
      <tr>
        <td style="padding:32px 32px 8px;">
          <p style="margin:0 0 4px;font-size:13px;letter-spacing:0.14em;text-transform:uppercase;color:#b07d2b;font-weight:700;">KinFolk</p>
          <h1 style="margin:0;font-family:Georgia,'Times New Roman',serif;font-size:26px;font-weight:600;color:#1e1c19;">Reset your password</h1>
        </td>
      </tr>
      <tr>
        <td style="padding:16px 32px 8px;font-size:15px;line-height:1.6;color:#4a463f;">
          <p style="margin:0 0 14px;">Hello {safe_name},</p>
          <p style="margin:0 0 20px;">We received a request to reset the password for your KinFolk account. This link works once and expires in {minutes} minutes.</p>
          <p style="margin:0 0 22px;">
            <a href="{safe_url}" style="display:inline-block;background:#1d5a45;color:#ffffff;text-decoration:none;font-weight:600;padding:13px 22px;border-radius:999px;">Choose a new password</a>
          </p>
          <p style="margin:0 0 14px;font-size:13px;color:#7b756a;">Or paste this link into your browser:<br /><span style="word-break:break-all;color:#1d5a45;">{safe_url}</span></p>
          <p style="margin:0 0 8px;font-size:13px;color:#7b756a;">If you did not ask for a reset, you can safely ignore this email — your current password will keep working.</p>
        </td>
      </tr>
      <tr>
        <td style="padding:16px 32px 28px;font-size:12px;color:#9a9488;">— The KinFolk keepers · Every name kept, every story told.</td>
      </tr>
    </table>
  </body>
</html>
"""
    send_email(to_email, subject, text_body, html_body)
