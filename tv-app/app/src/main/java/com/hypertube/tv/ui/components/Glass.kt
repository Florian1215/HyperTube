package com.hypertube.tv.ui.components

import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.RenderEffect
import android.graphics.RuntimeShader
import android.graphics.Shader
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.addOutline
import androidx.compose.ui.graphics.asComposeRenderEffect
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.layer.GraphicsLayer
import androidx.compose.ui.graphics.layer.drawLayer
import androidx.compose.ui.graphics.rememberGraphicsLayer
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.positionOnScreen
import androidx.compose.ui.unit.dp
import com.hypertube.tv.ui.theme.HtColors
import com.hypertube.tv.ui.theme.LocalDarkMode

// Liquid glass of tvOS: the elements over an image show it blurred and bent by their edges, under a thin reflection.
// glassSource records what is behind, glass draws it again through the element.
// The blur needs Android 12 and the bent edges Android 13, the glass is only translucent on the older TVs

// What is behind the glass elements
class GlassSource internal constructor(internal val layer: GraphicsLayer) {
    internal var coordinates: LayoutCoordinates? = null
    // Read by the glass elements: they are drawn again after what is behind them
    internal var version by mutableIntStateOf(0)
}

// The backdrop of the stage the element is in, null elsewhere: the glass is then translucent over the page
val LocalStageGlass = staticCompositionLocalOf<GlassSource?> { null }

// The whole screen, for what opens over it (dialogs, account menu, notifications)
val LocalScreenGlass = staticCompositionLocalOf<GlassSource?> { null }

@Composable
fun rememberGlassSource(): GlassSource? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S)
        return null
    val layer = rememberGraphicsLayer()
    return remember(layer) { GlassSource(layer) }
}

fun Modifier.glassSource(source: GlassSource?): Modifier = if (source == null) this else this
    .onPlaced { source.coordinates = it }
    .drawWithContent {
        source.layer.record { this@drawWithContent.drawContent() }
        drawLayer(source.layer)
        source.version++
    }

// dense: more opaque, for the texts of a panel
@Composable
fun Modifier.glass(shape: Shape, source: GlassSource? = LocalStageGlass.current, dense: Boolean = false): Modifier {
    val dark = LocalDarkMode.current
    val page = HtColors.DWhite
    val light = HtColors.DBlack
    val layer = if (source != null) rememberGraphicsLayer() else null
    val state = remember { GlassState() }
    val tint = when {
        source == null -> page.copy(alpha = if (dense) 0.94f else 0.4f)
        dense -> page.copy(alpha = 0.72f)
        else -> page.copy(alpha = if (dark) 0.3f else 0.5f)
    }

    return onPlaced { state.coordinates = it }.drawBehind {
        val outline = shape.createOutline(size, layoutDirection, this)
        val behind = source?.coordinates?.takeIf { it.isAttached }
        val here = state.coordinates?.takeIf { it.isAttached }

        if (source != null && layer != null && behind != null && here != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            source.version
            // On the screen and not in the window: the dialogs and the menus have their own
            val shift = behind.positionOnScreen() - here.positionOnScreen()
            layer.renderEffect = state.effect(size, (outline as? Outline.Rounded)?.roundRect?.topLeftCornerRadius?.x ?: 0f, blur = (if (dense) 22.dp else 9.dp).toPx(), bend = 12.dp.toPx())
            layer.record { translate(shift.x, shift.y) { drawLayer(source.layer) } }
            state.path.rewind()
            state.path.addOutline(outline)
            clipPath(state.path) { drawLayer(layer) }
        }
        drawOutline(outline, tint)
        drawOutline(outline, Brush.verticalGradient(0f to light.copy(alpha = 0.16f), 0.5f to light.copy(alpha = 0.06f), 1f to light.copy(alpha = 0.1f)))
        // Light caught by the edges, brighter at two opposite corners
        val edge = if (dark) Color.White else Color.Black
        drawOutline(
            outline,
            Brush.linearGradient(0f to edge.copy(alpha = 0.55f), 0.45f to edge.copy(alpha = 0.12f), 0.6f to edge.copy(alpha = 0.12f), 1f to edge.copy(alpha = 0.4f), start = Offset.Zero, end = Offset(size.width, size.height)),
            style = Stroke(1.dp.toPx()),
        )
    }
}

private class GlassState {
    var coordinates: LayoutCoordinates? = null
    val path = Path()
    private var key: Any? = null
    private var cached: androidx.compose.ui.graphics.RenderEffect? = null

    // Only made again when the size changes
    @RequiresApi(Build.VERSION_CODES.S)
    fun effect(size: Size, radius: Float, blur: Float, bend: Float): androidx.compose.ui.graphics.RenderEffect? {
        val wanted = listOf(size, radius, blur, bend)
        if (wanted != key) {
            key = wanted
            val vivid = RenderEffect.createColorFilterEffect(ColorMatrixColorFilter(ColorMatrix().apply { setSaturation(1.5f) }))
            val blurred = RenderEffect.createBlurEffect(blur, blur, vivid, Shader.TileMode.CLAMP)
            cached = (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) bent(blurred, size, radius, bend) else blurred).asComposeRenderEffect()
        }
        return cached
    }
}

@RequiresApi(Build.VERSION_CODES.TIRAMISU)
private fun bent(input: RenderEffect, size: Size, radius: Float, bend: Float): RenderEffect {
    val shader = RuntimeShader(BEND)
    shader.setFloatUniform("size", size.width, size.height)
    shader.setFloatUniform("radius", radius.coerceAtMost(size.minDimension / 2))
    shader.setFloatUniform("bend", bend)
    return RenderEffect.createChainEffect(RenderEffect.createRuntimeShaderEffect(shader, "content"), input)
}

// Lens: near the edges of the rounded rectangle, the image is taken further inside, along the normal of the edge
private const val BEND = """
uniform shader content;
uniform float2 size;
uniform float radius;
uniform float bend;

float edge(float2 p) {
    float2 q = abs(p) - size * 0.5 + radius;
    return min(max(q.x, q.y), 0.0) + length(max(q, float2(0.0))) - radius;
}

half4 main(float2 position) {
    float2 p = position - size * 0.5;
    float near = clamp(1.0 + edge(p) / bend, 0.0, 1.0);
    float2 normal = float2(edge(p + float2(1.0, 0.0)) - edge(p - float2(1.0, 0.0)), edge(p + float2(0.0, 1.0)) - edge(p - float2(0.0, 1.0)));
    float strength = length(normal);
    normal = strength > 0.001 ? normal / strength : float2(0.0);
    return content.eval(clamp(position - normal * near * near * bend * 1.6, float2(0.5), size - 0.5));
}
"""
