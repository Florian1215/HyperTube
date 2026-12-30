package com.hypertube.tv.util

import android.icu.text.RelativeDateTimeFormatter
import java.text.NumberFormat
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.temporal.ChronoUnit
import java.util.Currency
import java.util.Locale

fun parseDate(value: String?): LocalDate? {
    if (value.isNullOrBlank())
        return null
    return runCatching { LocalDate.parse(value.take(10)) }.getOrNull()
}

fun formatDate(value: String?): String? =
    parseDate(value)?.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG).withLocale(Locale.getDefault()))

fun isFuture(value: String?): Boolean = parseDate(value)?.isAfter(LocalDate.now()) == true

fun formatTime(seconds: Long): String {
    val total = seconds.coerceAtLeast(0)
    val h = total / 3600
    val m = (total % 3600) / 60
    val s = total % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}

fun formatRuntime(minutes: Int): String = "%dh%02d".format(minutes / 60, minutes % 60)

fun displayCountry(code: String): String = Locale("", code).getDisplayCountry(Locale.getDefault()).ifBlank { code }

fun formatMoney(value: Long): String? = value.takeIf { it > 0 }?.let {
    NumberFormat.getCurrencyInstance(Locale.getDefault()).apply {
        currency = Currency.getInstance("USD")
        maximumFractionDigits = 0
    }.format(it)
}

private const val TMDB_CANTONESE = "cn"
private const val CANTONESE = "yue"

fun displayLanguage(code: String?): String? = code?.let { Locale(if (it == TMDB_CANTONESE) CANTONESE else it).getDisplayLanguage(Locale.getDefault()).ifBlank { it } }
    ?.replaceFirstChar { it.titlecase(Locale.getDefault()) }

fun relativeTime(value: String?): String {
    if (value.isNullOrBlank())
        return ""
    val date = runCatching { OffsetDateTime.parse(value) }.getOrNull()
        ?: value.toLongOrNull()?.let { OffsetDateTime.ofInstant(java.time.Instant.ofEpochMilli(it), java.time.ZoneId.systemDefault()) }
        ?: return formatDate(value) ?: ""
    val now = OffsetDateTime.now()
    val minutes = ChronoUnit.MINUTES.between(date, now)
    return android.text.format.DateUtils.getRelativeTimeSpanString(
        date.toInstant().toEpochMilli(), now.toInstant().toEpochMilli(),
        if (minutes < 60) android.text.format.DateUtils.MINUTE_IN_MILLIS else android.text.format.DateUtils.DAY_IN_MILLIS,
    ).toString()
}

fun relativeDate(value: String?): String? {
    val date = parseDate(value) ?: return null
    val days = ChronoUnit.DAYS.between(date, LocalDate.now()).coerceAtLeast(0)
    val formatter = RelativeDateTimeFormatter.getInstance(Locale.getDefault())
    val (count, unit) = when {
        days == 0L -> return formatter.format(RelativeDateTimeFormatter.Direction.THIS, RelativeDateTimeFormatter.AbsoluteUnit.DAY)
        days == 1L -> return formatter.format(RelativeDateTimeFormatter.Direction.LAST, RelativeDateTimeFormatter.AbsoluteUnit.DAY)
        days < 7 -> days to RelativeDateTimeFormatter.RelativeUnit.DAYS
        days < 30 -> days / 7 to RelativeDateTimeFormatter.RelativeUnit.WEEKS
        days < 365 -> days / 30 to RelativeDateTimeFormatter.RelativeUnit.MONTHS
        else -> days / 365 to RelativeDateTimeFormatter.RelativeUnit.YEARS
    }
    return formatter.format(count.toDouble(), RelativeDateTimeFormatter.Direction.LAST, unit)
}
