import {NextConfig} from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const serverName = process.env.SERVER_NAME?.replace(/^\w+:\/\//, "").replace(/[:/].*$/, "");

const reportedPolicy = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' https: data: blob:",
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
            {key: "Content-Security-Policy", value: "object-src 'none'; base-uri 'self'; frame-ancestors 'self'"},
            ...(process.env.NODE_ENV === "production" ? [{key: "Content-Security-Policy-Report-Only", value: reportedPolicy}] : []),
        ]}];
    },
    async redirects() {
        return [
            {source: "/:locale(en|fr|de)", destination: "/", permanent: false},
            {source: "/:locale(en|fr|de)/:path*", destination: "/:path*", permanent: false},
        ];
    },
};

const withNextIntl = createNextIntlPlugin();
export default withNextIntl(nextConfig);
