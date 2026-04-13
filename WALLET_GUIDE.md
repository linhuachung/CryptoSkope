# Wallet & API — Implementation Guide

> Stack: Next.js 15 · ethers.js v5 · MetaMask · Sonner toasts

---

## What was built

| Feature | File |
|---|---|
| MetaMask connect / disconnect | `hooks/useWallet.ts` |
| Copy address + toast feedback | `components/wallet-popup.tsx` |
| Global toast provider | `app/layout.tsx` |
| 60s server cache (anti-429) | `app/api/crypto/route.ts` |
| Safe polling with backoff | `hooks/useAutoRefresh.ts` |

---

## 1. Connect Wallet

Clicking **Connect Wallet** calls `eth_requestAccounts` — MetaMask popup opens automatically.

```ts
const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
```

Three outcomes, each with a toast:

| Outcome | Toast |
|---|---|
| MetaMask not installed | `toast.error` + Install button |
| User approved | `toast.success` with truncated address |
| User rejected (code 4001) | `toast.warning` "Connection cancelled" |

---

## 2. Copy Address

The address row in `WalletPopup` is a `<button>`. Click it → copies full address to clipboard.

```ts
navigator.clipboard.writeText(account).then(() => {
  toast.success('Address copied!');
  setCopied(true);
  setTimeout(() => setCopied(false), 2000);
});
```

Icon swaps: `CopyIcon` → `CheckIcon` (green) for 2 seconds, then reverts.

---

## 3. Disconnect Wallet

Two things happen on disconnect:

**1 — Clear app state immediately**
```ts
userDisconnectedRef.current = true;
setAccount(null);
setBalance('0');
setNetwork(null);
setIsOpen(false);
```

**2 — Revoke MetaMask permission** (removes site from Connected Sites)
```ts
await window.ethereum.request({
  method: 'wallet_revokePermissions',
  params: [{ eth_accounts: {} }],
});
```

> `wallet_revokePermissions` requires MetaMask ≥ 11.x. Older versions fall through silently.

### Why the old disconnect didn't work

`useEffect` had `[account]` as a dependency. When `account` became `null`, the effect re-ran, called `eth_accounts`, MetaMask still had the session → address restored immediately. Fix: change deps to `[]`, add `userDisconnectedRef` guard.

---

## 4. Rate Limit (429) Protection

CoinGecko's free tier is strict. Two layers of protection:

**Server cache** — `/api/crypto` only calls CoinGecko once per 60 seconds:
```ts
if (cachedData && now < cacheExpiresAt) {
  return NextResponse.json(cachedData);
}
```

**Stale fallback** — on 429, serve last known data instead of crashing:
```ts
if (response.status === 429 && cachedData) {
  return NextResponse.json(cachedData);
}
```

**Exponential backoff** — client doubles wait time on each consecutive failure:
```ts
const delay = errors > 0
  ? Math.min(interval * 2 ** errors, MAX_BACKOFF_MS)
  : interval;
```

---

## Acceptance Criteria

### Wallet
- [x] No MetaMask → toast with Install link appears
- [x] With MetaMask → popup triggers on click
- [x] Approve → header shows `0xaf65...993b`, success toast
- [x] Reject → warning toast, no crash
- [x] Disconnect → header resets, `eth_accounts` returns `[]`
- [x] Refresh after disconnect → stays disconnected
- [x] Switch account in MetaMask → header updates automatically

### Copy
- [x] Click address → full address in clipboard
- [x] Icon → green ✓ for 2s then reverts
- [x] Toast appears with truncated address

### Rate Limit
- [x] Reload within 60s → `X-Cache: HIT` in Network tab
- [x] On 429 → table still shows last data, no error screen
- [x] Failed fetch → next retry waits longer

---

## Testing Checklist

```
✅ Connect with MetaMask installed        → success toast
✅ Connect without MetaMask               → error toast + Install button
✅ Click address in popup                 → clipboard + CheckIcon + toast
✅ Click disconnect                       → header resets + success toast
✅ Refresh page after disconnect          → NOT auto-reconnected
✅ Switch MetaMask account manually       → header updates
✅ Lock MetaMask                          → header resets to "Connect Wallet"
✅ Reload page 5× quickly                → X-Cache: HIT (no 429)
✅ Kill internet                          → table shows stale data, no crash
```

---

## References to Existing Patterns in the Codebase

### 1. `useRef` as a stable read inside event listeners
**File**: `hooks/useWallet.ts`

MetaMask's `chainChanged` callback is registered once inside `useEffect([], [])`. By the time it fires, the React `account` state it closed over is stale. `accountRef` gives the listener a live read without re-registering it.

```ts
// hooks/useWallet.ts
const accountRef = useRef<string | null>(null);
accountRef.current = account; // kept in sync on every render

const handleChainChanged = () => {
  if (accountRef.current) {          // always reads the latest value
    updateBalance(accountRef.current);
    updateNetwork();
  }
};
```

Same pattern, different purpose — `userDisconnectedRef` prevents `checkConnection` from auto-reconnecting after the user intentionally disconnects:

```ts
const userDisconnectedRef = useRef(false);

// inside checkConnection:
if (!window.ethereum || userDisconnectedRef.current) return;
```

---

### 2. `useEffect` cleanup — removing MetaMask listeners
**File**: `hooks/useWallet.ts`

Listeners registered with `window.ethereum.on` must be torn down on unmount. The returned cleanup function mirrors the pattern used for any DOM/external subscription in React:

```ts
useEffect(() => {
  window.ethereum.on('accountsChanged', handleAccountsChanged);
  window.ethereum.on('chainChanged', handleChainChanged);

  return () => {
    window.ethereum.removeListener('accountsChanged', handleAccountsChanged);
    window.ethereum.removeListener('chainChanged', handleChainChanged);
  };
}, []);
```

---

### 3. ethers.js provider + balance read
**File**: `hooks/useWallet.ts`

A thin factory keeps provider creation in one place. `formatEther` converts the raw `BigNumber` (wei) to a human-readable ETH string:

```ts
const getProvider = () =>
  new ethers.providers.Web3Provider(window.ethereum as ethers.providers.ExternalProvider);

const updateBalance = async (address: string) => {
  const provider = getProvider();
  const raw = await provider.getBalance(address);
  setBalance(parseFloat(ethers.utils.formatEther(raw)).toFixed(4));
};
```

---

### 4. Sonner toast with action button
**File**: `hooks/useWallet.ts`

When MetaMask is absent, the toast doubles as a CTA — the `action` option renders a clickable button inside the toast itself:

```ts
toast.error('MetaMask not detected', {
  description: 'Install the MetaMask extension to connect your wallet.',
  action: {
    label: 'Install',
    onClick: () => window.open('https://metamask.io/download/', '_blank'),
  },
  duration: 6000,
});
```

The same `toast` import (`sonner`) is used in `components/wallet-popup.tsx` for clipboard feedback:

```ts
toast.success('Address copied!', {
  description: `${account.slice(0, 10)}...${account.slice(-6)}`,
  duration: 2000,
});
```

---

### 5. Tailwind `group` / `group-hover` for icon reveal
**File**: `components/wallet-popup.tsx`

The copy icon is hidden at 40% opacity and only becomes fully visible on row hover. The `group` class on the parent + `group-hover:` utilities on the child achieve this without any JS:

```tsx
<button className="group w-full flex items-center justify-between ...">
  <span className="text-sm font-mono select-none">
    {account.slice(0, 6)}...{account.slice(-4)}
  </span>
  <span className="text-muted-foreground group-hover:text-primary transition-colors">
    <CopyIcon className="h-4 w-4 opacity-40 group-hover:opacity-100 transition-opacity" />
  </span>
</button>
```

---

### 6. `useRef` concurrency guard in `useAutoRefresh`
**File**: `hooks/useAutoRefresh.ts`

React StrictMode mounts components twice in development, which would fire two simultaneous fetches. `isFetchingRef` acts as a mutex — the second call bails out immediately if one is already in flight:

```ts
const isFetchingRef = useRef(false);

const fetchAndUpdate = async () => {
  if (isFetchingRef.current) return;
  isFetchingRef.current = true;
  try {
    // ...fetch...
  } finally {
    isFetchingRef.current = false;
  }
};
```

---

### 7. Exponential backoff for failed polls
**File**: `hooks/useAutoRefresh.ts`

On consecutive errors the next retry is delayed by `interval × 2ⁿ`, capped at 5 minutes. This keeps the app quiet when the API is down instead of hammering it:

```ts
const MAX_BACKOFF_MS = 5 * 60_000;
const consecutiveErrorsRef = useRef(0);

const scheduleNext = () => {
  const delay = consecutiveErrorsRef.current > 0
    ? Math.min(interval * 2 ** consecutiveErrorsRef.current, MAX_BACKOFF_MS)
    : interval;

  timeoutId = setTimeout(async () => {
    await fetchAndUpdate();
    if (mounted) scheduleNext();
  }, delay);
};
```

---

### 8. Module-level server cache in a Next.js Route Handler
**File**: `app/api/crypto/route.ts`

Variables declared at module scope persist across requests in the same Node.js process. This gives a cheap, zero-dependency in-memory cache — CoinGecko is called at most once per 60 seconds regardless of how many clients hit the route:

```ts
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
  // ...fetch from CoinGecko, update cachedData...
}
```

On a `429` response the route falls back to stale data instead of propagating the error to the client:

```ts
if (response.status === 429 && cachedData) {
  return NextResponse.json(cachedData, { headers: { 'X-Cache': 'STALE' } });
}
```
