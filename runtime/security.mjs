import {isIP} from 'node:net';

export const release = '7.0.0';
export function securityHeaders(res, secure) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https: http:; media-src 'self' blob: https:; connect-src 'self'; frame-src https://www.youtube-nocookie.com https://www.youtube.com https://www.facebook.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; worker-src 'self'");
  if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
}

// Bounded token buckets. The global concurrency cap still protects against
// distributed clients and does not depend on forwarding headers.
export function createGate({maxEntries=4096, clock=Date.now}={}) {
  const buckets=new Map();
  return {take(key, capacity, period) {
    const now=clock();
    let row=buckets.get(key);
    if (!row) {
      if(buckets.size>=maxEntries) {
        for(const [k,r] of buckets) if(now-r.at>=r.period) buckets.delete(k);
        if(buckets.size>=maxEntries) return false;
      }
      row={tokens:capacity,at:now,period};
      buckets.set(key,row);
    }
    row.tokens=Math.min(capacity,row.tokens+(now-row.at)*capacity/period);
    row.at=now;
    if(row.tokens<1)return false;
    row.tokens--;
    return true;
  }, get size(){return buckets.size;}};
}
export function clientIP(req, railway) {
  const chain=String(req.headers['x-forwarded-for']||'').split(',');
  const last=chain.at(-1)?.trim();
  return railway&&isIP(last)?last:req.socket.remoteAddress||'local';
}
export function bodyLimit(path) {
  if(path==='/api/admin/upload')return 6_200_000;
  if(path==='/api/v5/customer/proof'||path==='/api/admin/import')return 2_200_000;
  if(path.startsWith('/api/auth/')||path==='/api/v5/staff/login')return 4096;
  return 65_536;
}
export function reject(res,status,detail,retry) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Connection':'close',...(retry?{'Retry-After':String(retry)}:{})});
  res.end(JSON.stringify({detail}));
}
