
import { randomUUID } from "node:crypto";

const COOKIE_NAME = "kerala_visitor";
const REDIS_KEY = "kerala-catering:total-unique-visitors";

export default async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");

    if (req.method !== "GET") {
        res.setHeader("Allow", "GET");

        return res.status(405).json({
            error: "Method not allowed"
        });
    }

    const redisUrl = process.env.UPSTASH_REDIS_REST_URL;
    const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;

    if (!redisUrl || !redisToken) {
        return res.status(500).json({
            error: "Visitor counter is not configured"
        });
    }

    try {
        const cookies = parseCookies(req.headers.cookie || "");

        let visitorId = cookies[COOKIE_NAME];

        const validVisitorId =
            typeof visitorId === "string" &&
            /^[a-f0-9-]{36}$/i.test(visitorId);

        if (!validVisitorId) {
            visitorId = randomUUID();

            res.setHeader(
                "Set-Cookie",
                `${COOKIE_NAME}=${visitorId}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`
            );
        }

        const script = `
            local added = redis.call(
                "SADD",
                KEYS[1],
                ARGV[1]
            )

            local total = redis.call(
                "SCARD",
                KEYS[1]
            )

            return total
        `;

        const redisResponse = await fetch(
            `${redisUrl.replace(/\/$/, "")}/pipeline`,
            {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${redisToken}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify([
                    [
                        "EVAL",
                        script,
                        "1",
                        REDIS_KEY,
                        visitorId
                    ]
                ])
            }
        );

        if (!redisResponse.ok) {
            throw new Error("Redis request failed");
        }

        const results = await redisResponse.json();

        if (
            !Array.isArray(results) ||
            !results[0] ||
            results[0].error
        ) {
            throw new Error("Invalid Redis response");
        }

        const count = Number(results[0].result);

        if (!Number.isSafeInteger(count) || count < 0) {
            throw new Error("Invalid visitor count");
        }

        return res.status(200).json({
            count,
            type: "total-unique-visitors"
        });

    } catch (error) {
        console.error("Visitor counter error:", error.message);

        return res.status(500).json({
            error: "Unable to load visitor count"
        });
    }
}

function parseCookies(cookieHeader) {
    return cookieHeader.split(";").reduce((cookies, cookie) => {
        const separatorIndex = cookie.indexOf("=");

        if (separatorIndex === -1) {
            return cookies;
        }

        const name = cookie.slice(0, separatorIndex).trim();
        const value = cookie.slice(separatorIndex + 1).trim();

        if (name) {
            cookies[name] = value;
        }

        return cookies;
    }, {});
}
