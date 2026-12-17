"""Отправка кода подтверждения: SMS и email. Адаптеры — как для платежей: интерфейс + провайдеры.

SMS: настоящего шлюза пока нет → TestSmsProvider (SMS не уходит, код показываем на экране с пометкой).
Подключить шлюз: написать класс с методом send() и вернуть его из sms_provider() — остальной код не меняется.
Email: SMTP (например, Gmail с паролем приложения), если в backend/.env заданы SMTP_HOST, SMTP_USER, SMTP_PASSWORD.
Иначе — TestEmailProvider (тестовый режим). Код в ответе API бывает ТОЛЬКО у тестового провайдера (is_test).
В журнал код и пароль не пишем никогда.
"""
import smtplib
import ssl
from email.message import EmailMessage

from . import settings


class SendError(Exception):
    """Не удалось отправить (сеть, неверный пароль SMTP…)."""


class SmsProvider:
    name = "sms"
    is_test = False

    def send(self, phone: str, text: str) -> None:
        raise NotImplementedError


class TestSmsProvider(SmsProvider):
    """Тестовый режим: SMS не отправляется, сайт показывает код с пометкой «SMS ещё не подключены»."""
    name = "test"
    is_test = True

    def send(self, phone: str, text: str) -> None:
        return None


class EmailProvider:
    name = "email"
    is_test = False

    def send(self, to: str, subject: str, text: str) -> None:
        raise NotImplementedError


class TestEmailProvider(EmailProvider):
    """SMTP не настроен: письмо не уходит, код показываем на экране с пометкой «тестовый режим»."""
    name = "test"
    is_test = True

    def send(self, to: str, subject: str, text: str) -> None:
        return None


class SmtpEmailProvider(EmailProvider):
    name = "smtp"

    def send(self, to: str, subject: str, text: str) -> None:
        msg = EmailMessage()
        msg["From"] = settings.SMTP_FROM if "<" in settings.SMTP_FROM else f"FlexPass <{settings.SMTP_FROM}>"
        msg["To"] = to
        msg["Subject"] = subject
        msg.set_content(text)
        context = ssl.create_default_context()
        try:
            if settings.SMTP_PORT == 465:
                with smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, context=context, timeout=15) as smtp:
                    smtp.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                    smtp.send_message(msg)
            else:
                with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=15) as smtp:
                    smtp.starttls(context=context)
                    smtp.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                    smtp.send_message(msg)
        except (OSError, smtplib.SMTPException) as err:
            # В текст ошибки не попадает ни код, ни пароль SMTP — только тип ошибки
            raise SendError(type(err).__name__) from None


def sms_provider() -> SmsProvider:
    return TestSmsProvider()


def email_provider() -> EmailProvider:
    if settings.SMTP_HOST and settings.SMTP_USER and settings.SMTP_PASSWORD:
        return SmtpEmailProvider()
    return TestEmailProvider()


def modes() -> dict:
    """Режимы отправки для /api/health и экрана: test или настоящий."""
    return {"sms": sms_provider().name, "email": email_provider().name}


# Тексты сообщений: коротко и на языке пользователя (сайт присылает lang: ru, ky или en).
CODE_TEXTS = {
    "ru": ("Код FlexPass", "Ваш код FlexPass: {code}. Действует {minutes} минут."),
    "ky": ("FlexPass коду", "Сиздин FlexPass кодуңуз: {code}. {minutes} мүнөт жарактуу."),
    "en": ("FlexPass code", "Your FlexPass code: {code}. Valid for {minutes} minutes."),
}


def code_message(code: str, purpose: str, lang: str = "ru") -> tuple[str, str]:
    subject, text = CODE_TEXTS.get(lang, CODE_TEXTS["ru"])
    return subject, text.format(code=code, minutes=settings.CODE_MINUTES)
