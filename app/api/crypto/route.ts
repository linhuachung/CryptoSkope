import { NextResponse } from 'next/server';

const CACHE_TTL_MS = 60_000;

let cachedData: unknown = null;
let cacheExpiresAt = 0;

export async function GET() {
  const now = Date.now();

  if (cachedData && now < cacheExpiresAt) {
    return NextResponse.json(cachedData, {
      headers: { 'Cache-Control': 'public, s-maxage=60', 'X-Cache': 'HIT' },
    });
  }

  try {
    const response = await fetch(
      'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&category=theta-ecosystem&order=market_cap_desc&per_page=100&page=1&sparkline=true&price_change_percentage=1h,24h,7d',
      {
        headers: {
          'Accept': 'application/json',
          'X-CG-API-KEY': process.env.NEXT_PUBLIC_COINGECKO_API_KEY || '',
        },
      }
    );

    if (!response.ok) {
      // Serve stale cache on 429 rather than propagating the error
      if (response.status === 429 && cachedData) {
        console.warn('[/api/crypto] Rate-limited by CoinGecko — serving stale cache');
        return NextResponse.json(cachedData, { headers: { 'X-Cache': 'STALE' } });
      }
      const errorData = await response.json().catch(() => null);
      return NextResponse.json(
        { error: errorData?.error || `Failed to fetch data: ${response.status} ${response.statusText}` },
        { status: response.status }
      );
    }

    const data = await response.json();
    cachedData = data;
    cacheExpiresAt = now + CACHE_TTL_MS;

    return NextResponse.json(data, {
      headers: { 'Cache-Control': 'public, s-maxage=60', 'X-Cache': 'MISS' },
    });
  } catch (error) {
    console.error('[/api/crypto] Error:', error);
    if (cachedData) {
      return NextResponse.json(cachedData, { headers: { 'X-Cache': 'STALE' } });
    }
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
