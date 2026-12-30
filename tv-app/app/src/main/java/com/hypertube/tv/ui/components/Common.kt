@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.hypertube.tv.ui.components

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.Star
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.ImageShader
import androidx.compose.ui.graphics.ShaderBrush
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.imageResource
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.Text
import coil3.compose.AsyncImage
import com.hypertube.tv.R
import com.hypertube.tv.data.ServerConfig
import com.hypertube.tv.data.User
import com.hypertube.tv.ui.theme.HtColors
import com.hypertube.tv.ui.theme.HtFonts
import com.hypertube.tv.ui.theme.HtShapes
import com.hypertube.tv.ui.theme.HtText
import com.hypertube.tv.ui.theme.LocalAccent
import com.hypertube.tv.ui.theme.LocalDarkMode
import java.util.Locale
import kotlin.math.roundToInt

@Composable
fun Logo(modifier: Modifier = Modifier, height: Dp = 20.dp, color: Color = HtColors.DBlack) {
    Image(
        painter = painterResource(R.drawable.ic_logo),
        contentDescription = stringResource(R.string.app_name),
        modifier = modifier.height(height).width(height * 347 / 21),
        colorFilter = ColorFilter.tint(color),
        contentScale = ContentScale.Fit,
    )
}

@Composable
fun ColorsBar(modifier: Modifier = Modifier, height: Dp = 12.dp) {
    Row(modifier.fillMaxWidth().height(height)) {
        HtColors.stripes.forEach { Box(Modifier.weight(1f).fillMaxHeight().background(it)) }
    }
}

@Composable
fun NetworkImage(url: String?, modifier: Modifier = Modifier, contentDescription: String? = null, contentScale: ContentScale = ContentScale.Crop, noise: Boolean = true) {
    Box(modifier.background(HtColors.DWhiteLight).then(if (noise) Modifier.noise() else Modifier)) {
        val full = ServerConfig.fileUrl(url)
        if (full != null)
            AsyncImage(model = full, contentDescription = contentDescription, contentScale = contentScale, modifier = Modifier.fillMaxSize())
    }
}

private val NoiseFilter = ColorFilter.colorMatrix(ColorMatrix(floatArrayOf(
    1.875f, 0f, 0f, 0f, -79.7f,
    0f, 1.875f, 0f, 0f, -79.7f,
    0f, 0f, 1.875f, 0f, -79.7f,
    0f, 0f, 0f, 1f, 0f,
)))

@Composable
fun Modifier.noise(alpha: Float = 0.4f): Modifier {
    val texture = ImageBitmap.imageResource(R.drawable.noise)
    val brush = remember(texture) { ShaderBrush(ImageShader(texture, TileMode.Repeated, TileMode.Repeated)) }

    return graphicsLayer(compositingStrategy = CompositingStrategy.Offscreen).drawWithContent {
        drawContent()
        drawRect(brush, alpha = alpha, colorFilter = NoiseFilter, blendMode = BlendMode.Overlay)
    }
}

@Composable
fun ProfilePicture(user: User, modifier: Modifier = Modifier, size: Dp = 40.dp) {
    Box(
        modifier = modifier.size(size).clip(CircleShape).background(HtColors.named(user.color)).noise(alpha = 0.3f).border(1.dp, HtColors.Black, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        val picture = ServerConfig.fileUrl(user.profilePicture)
        if (picture != null)
            AsyncImage(model = picture, contentDescription = user.username, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        else
            Text(
                user.username.take(2).uppercase(Locale.getDefault()),
                style = TextStyle(fontFamily = HtFonts.Condensed, fontSize = (size.value * 0.45f).sp, lineHeight = (size.value * 0.45f).sp, letterSpacing = 0.025.em),
                color = HtColors.Black,
            )
    }
}

@Composable
fun AvatarStack(users: List<User>, modifier: Modifier = Modifier, size: Dp = 32.dp, max: Int = 5) {
    val shown = users.take(max)
    val hidden = users.size - shown.size
    val count = shown.size + if (hidden > 0) 1 else 0

    Box(modifier) {
        shown.forEachIndexed { index, user ->
            ProfilePicture(user, size = size, modifier = Modifier.offset(x = size * 0.7f * index).zIndex(index.toFloat()))
        }
        if (hidden > 0)
            Box(Modifier.offset(x = size * 0.7f * shown.size).size(size).clip(CircleShape).background(HtColors.Black).border(1.dp, HtColors.White, CircleShape), contentAlignment = Alignment.Center) {
                Text("+$hidden", style = HtText.Bold.copy(fontSize = 11.sp, lineHeight = 13.sp), color = HtColors.White)
            }
        Box(Modifier.width(size + size * 0.7f * (count - 1).coerceAtLeast(0)).height(size))
    }
}

@Composable
fun EpisodeLabel(season: Int, episode: Int, modifier: Modifier = Modifier, color: Color = HtColors.DBlack) {
    Text(stringResource(R.string.serie_season_episode, season, episode), style = HtText.Small, color = color, modifier = modifier)
}

@Composable
fun SectionTitle(title: String, modifier: Modifier = Modifier, onClick: (() -> Unit)? = null) {
    if (onClick == null)
        Text(title.uppercase(), style = HtText.Section, modifier = modifier.padding(vertical = 6.dp))
    else
        FocusSurface(
            onClick = onClick,
            modifier = modifier,
            shape = HtShapes.Tag,
            focusedScale = 1f,
            focusedContainerColor = LocalAccent.current,
            focusedContentColor = HtColors.Black,
        ) {
            Text("$title >".uppercase(), style = HtText.Section, modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp))
        }
}

@Composable
fun BigTitle(
    title: String,
    modifier: Modifier = Modifier,
    exponent: String? = null,
    style: TextStyle = HtText.Title,
    maxLines: Int = 1,
    textAlign: TextAlign? = null,
    exponentSize: TextUnit = (style.fontSize.value * 0.36f).coerceAtLeast(12f).sp,
) {
    Row(modifier) {
        Text(title.uppercase(), style = style, maxLines = maxLines, overflow = TextOverflow.Ellipsis, textAlign = textAlign, modifier = Modifier.weight(1f, fill = false))
        if (!exponent.isNullOrBlank())
            Text(exponent, style = HtText.Label.copy(fontSize = exponentSize, lineHeight = exponentSize), modifier = Modifier.padding(start = 5.dp, top = with(LocalDensity.current) { (style.fontSize * 0.08f).toDp() }))
    }
}

@Composable
fun ProgressLine(fraction: Float, modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().height(5.dp).background(HtColors.White.copy(alpha = 0.3f))) {
        Box(Modifier.fillMaxHeight().fillMaxWidth(fraction.coerceIn(0f, 1f)).background(LocalAccent.current))
    }
}

val BottomGradient = Brush.verticalGradient(0f to Color.Transparent, 0.4f to Color.Transparent, 1f to HtColors.Black.copy(alpha = 0.95f))

val CompleteColor = HtColors.Black.copy(alpha = 0.6f)

@Composable
fun Placeholder(modifier: Modifier = Modifier, shape: Shape = HtShapes.Image) {
    val dark = LocalDarkMode.current
    val from = if (dark) HtColors.BlackLight else Color(0xFFC8C8C8)
    val to = if (dark) Color(0xFF3A3A3A) else HtColors.WhiteLight
    val pulse = rememberInfiniteTransition(label = "loading")
        .animateFloat(0f, 1f, infiniteRepeatable(tween(1000, easing = FastOutSlowInEasing), RepeatMode.Reverse), label = "pulse")

    Box(modifier.clip(shape).drawBehind { drawRect(lerp(from, to, pulse.value)) })
}

@Composable
fun Rating(rating: Double, modifier: Modifier = Modifier) {
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("%.1f".format(rating / 2), style = HtText.Bold)
        Stars(rating / 2)
    }
}

@Composable
fun Stars(value: Double, modifier: Modifier = Modifier, size: Dp = 16.dp, emptyColor: Color = HtColors.Gray) {
    val fraction = ((value * 4).roundToInt() / 4f / STAR_COUNT).coerceIn(0f, 1f)
    val description = stringResource(R.string.media_rated, "%.1f".format(value))

    Box(modifier.semantics { contentDescription = description }) {
        Row { repeat(STAR_COUNT) { HtIcon(Icons.Default.Star, tint = emptyColor, size = size) } }
        Row(Modifier.drawWithContent { clipRect(right = this.size.width * fraction) { this@drawWithContent.drawContent() } }) {
            repeat(STAR_COUNT) { HtIcon(Icons.Default.Star, tint = LocalAccent.current, size = size) }
        }
    }
}

private const val STAR_COUNT = 5

fun starText(value: Double): String = "★".repeat(value.toInt()) + if (value % 1 != 0.0) "½" else ""

@Composable
fun OpinionBadges(liked: Boolean, commented: Boolean, size: Dp = 14.dp) {
    if (liked)
        HtIcon(Icons.Default.Favorite, size = size, contentDescription = stringResource(R.string.media_liked))
    if (commented)
        HtIcon(HtIcons.Comment, size = size, contentDescription = stringResource(R.string.media_commented))
}

@Composable
fun GenreTag(name: String, modifier: Modifier = Modifier) {
    Box(
        modifier.glass(HtShapes.Button).padding(horizontal = 12.dp, vertical = 3.dp),
    ) {
        Text(name.uppercase(), style = HtText.Tag.copy(fontSize = 18.sp, lineHeight = 20.sp), color = HtColors.DBlack, maxLines = 1)
    }
}

@Composable
fun SmallText(text: String, modifier: Modifier = Modifier, color: Color = HtColors.Gray) {
    Text(text, style = HtText.Small, color = color, modifier = modifier)
}

@Composable
fun Spinner(modifier: Modifier = Modifier, size: Dp = 40.dp, color: Color = HtColors.White) {
    val rotation = rememberInfiniteTransition(label = "spinner")
        .animateFloat(0f, 360f, infiniteRepeatable(tween(900, easing = LinearEasing), RepeatMode.Restart), label = "rotation")

    Canvas(modifier.size(size).graphicsLayer { rotationZ = rotation.value }) {
        val width = this.size.width * 0.12f
        drawArc(
            color, startAngle = 0f, sweepAngle = 270f, useCenter = false,
            topLeft = Offset(width / 2, width / 2), size = Size(this.size.width - width, this.size.height - width), style = Stroke(width, cap = StrokeCap.Round),
        )
    }
}
