import { randomUUID } from "node:crypto";

export default async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");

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

        let visitorId = cookies.kerala_visitor;

        if (!visitorId || !/^[a-f0-9-]{36}$/i.test(visitorId)) {
            visitorId = randomUUID();

            res.setHeader(
                "Set-Cookie",
                `kerala_visitor=${visitorId}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`
            );
        }

        const now = Date.now();

        const twentyFourHoursAgo = now - (24 * 60 * 60 * 1000);

        const redisKey = "kerala-catering:visitors:last-24-hours";

        const commands = [
            ["ZADD", redisKey, now, visitorId],

            ["ZREMRANGEBYSCORE", redisKey, "-inf", twentyFourHoursAgo],

            ["ZCARD", redisKey],

            ["EXPIRE", redisKey, 172800]
        ];

        const redisResponse = await fetch(
            `${redisUrl.replace(/\/$/, "")}/pipeline`,
            {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${redisToken}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify(commands)
            }
        );

        if (!redisResponse.ok) {
            throw new Error("Redis request failed");
        }

        const results = await redisResponse.json();

        if (!Array.isArray(results) || results.length < 3) {
            throw new Error("Invalid Redis response");
        }

        const count = Number(results[2]?.result);

        if (!Number.isInteger(count) || count < 0) {
            throw new Error("Invalid visitor count result");
        }

        return res.status(200).json({
            count,
            period: "last-24-hours"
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
