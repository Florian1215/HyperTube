import {NextRequest} from "next/server";
import {routing} from "@/i18n/routing";
import {drawPreview} from "@/utils/previewImage";
import {getPreviewTiles} from "@/utils/previewTiles";

/** The image of the link previews, see linkPreview: the page and its parameters are in the query. */
export async function GET(request: NextRequest) {
    const params = request.nextUrl.searchParams;
    const locale = routing.locales.find((name) => name === params.get("locale")) ?? routing.defaultLocale;
    const {image, complete} = await drawPreview(await getPreviewTiles(params, locale));

    return new Response(new Uint8Array(image), {headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": `public, max-age=${complete ? 86400 : 60}`,
    }});
}
