@file:OptIn(ExperimentalTvMaterial3Api::class)

package com.hypertube.tv.ui.people

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.ExperimentalTvMaterial3Api
import androidx.tv.material3.Text
import com.hypertube.tv.data.People
import com.hypertube.tv.ui.components.CardBorder
import com.hypertube.tv.ui.components.FocusRow
import com.hypertube.tv.ui.components.NetworkImage
import com.hypertube.tv.ui.components.SmallText
import com.hypertube.tv.ui.theme.HtColors
import com.hypertube.tv.ui.theme.HtShapes
import com.hypertube.tv.ui.theme.HtText

@Composable
fun PersonCard(people: People, onClick: () -> Unit) {
    FocusRow(onClick = onClick, modifier = Modifier.fillMaxWidth(), focusedScale = 1.03f) {
        Row(Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            NetworkImage(people.picture, Modifier.width(92.dp).height(124.dp).clip(HtShapes.Image).border(CardBorder, HtShapes.Image), contentDescription = people.name, noise = false)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(people.name, style = HtText.Bold.copy(fontSize = 18.sp, lineHeight = 23.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
                (people.character?.takeIf { it.isNotBlank() } ?: people.job ?: departmentName(people.department))?.let { SmallText(it) }
                if (people.knownFor.isNotEmpty())
                    Text(
                        people.knownFor.joinToString(", ") { it.title },
                        style = HtText.Small,
                        color = HtColors.Gray,
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(top = 4.dp),
                    )
            }
        }
    }
}
