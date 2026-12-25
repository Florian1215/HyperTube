import {NextConfig} from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const serverName = process.env.SERVER_NAME?.replace(/^\w+:\/\//, "").replace(/[:/].*$/, "");

// what the pages load: the tokens can't be sent elsewhere by an injected script. Only reported in the console for now
const reportedPolicy = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' https: data: blob:",
    // the video player (hls.js)
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    "connect-src 'self'",
].join("; ");

const nextConfig: NextConfig = {
    allowedDevOrigins: ["192.168.1.30", ...(serverName ? [serverName] : [])],
    images: {
        remotePatterns: [
            {
                protocol: "https",
                hostname: "image.tmdb.org",
                pathname: "/t/p/**",
            },
            {
                protocol: "https",
                hostname: "cdn.intra.42.fr"
            },
            {
                protocol: "https",
                hostname: "avatars.githubusercontent.com"
            },
            {
                protocol: "https",
                hostname: "gitlab.com",
                pathname: "/uploads/**",
            }
        ],
    },
    async headers() {
        return [{source: "/:path*", headers: [
            // no other site can display ours in a frame, to make someone connect a TV without knowing it
            {key: "Content-Security-Policy", value: "object-src 'none'; base-uri 'self'; frame-ancestors 'self'"},
            // the development server needs more than that
            ...(process.env.NODE_ENV === "production" ? [{key: "Content-Security-Policy-Report-Only", value: reportedPolicy}] : []),
        ]}];
    },
    // The URLs used to start with the locale
    async redirects() {
        return [
            {source: "/:locale(en|fr|de)", destination: "/", permanent: false},
            {source: "/:locale(en|fr|de)/:path*", destination: "/:path*", permanent: false},
        ];
    },
};

const withNextIntl = createNextIntlPlugin();
export default withNextIntl(nextConfig);
