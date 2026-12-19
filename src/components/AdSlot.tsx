import { ExternalLink, ShieldCheck } from 'lucide-react';
import type { Advertisement } from '../types';
import { isSafeLink } from '../lib/format';

interface AdSlotProps {
  ad?: Advertisement;
  className?: string;
  previewMode?: boolean;
}

/**
 * Renders administrator-supplied Adsterra / third-party publisher snippets strictly inside
 * a sandboxed iframe so external scripts remain completely isolated from the host app DOM,
 * authentication tokens, and user session.
 */
export function AdSlot({ ad, className = '', previewMode = false }: AdSlotProps) {
  if (!ad) return null;
  if (!previewMode && !ad.enabled) return null;

  const hasCode = ad.code.trim().length > 0;
  const hasSafeSmartlink = ad.smartlinkUrl.trim().length > 0 && isSafeLink(ad.smartlinkUrl);

  if (!hasCode && !hasSafeSmartlink && !previewMode) {
    return null;
  }

  const visibilityClass = previewMode
    ? ''
    : `${ad.showMobile ? 'block' : 'hidden'} ${ad.showDesktop ? 'md:block' : 'md:hidden'}`;

  const heightClass =
    ad.format === 'social_bar'
      ? 'h-16'
      : ad.format === 'native_banner'
        ? 'h-32'
        : 'h-24';

  const iframeDoc = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<style>
  html,body{margin:0;padding:0;background:#0b0b0e;color:#d4d4d8;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100%;overflow:hidden;}
</style>
</head>
<body>${ad.code}</body>
</html>`;

  return (
    <aside
      aria-label={`Advertisement slot: ${ad.label}`}
      className={`${visibilityClass} ${className}`}
    >
      <div className="rounded-xl border border-white/10 bg-[#0b0b0e] p-3">
        <div className="flex items-center justify-between gap-2 mb-2 text-[11px] text-neutral-400">
          <span className="truncate">{ad.label} · Sponsored</span>
          <span className="inline-flex items-center gap-1 shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 text-neutral-500" />
            Isolated frame
          </span>
        </div>

        {hasCode ? (
          <iframe
            title={`Ad placement ${ad.label}`}
            srcDoc={iframeDoc}
            sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
            className={`w-full ${heightClass} rounded-lg border-0 bg-[#050505]`}
          />
        ) : hasSafeSmartlink ? (
          <a
            href={ad.smartlinkUrl}
            target="_blank"
            rel="noopener noreferrer sponsored"
            className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg bg-[#15151a] hover:bg-[#1d1d24] transition-colors text-sm text-neutral-200"
          >
            <span className="truncate">Open Partner Link ({ad.label})</span>
            <ExternalLink className="w-4 h-4 text-[#ff1680] shrink-0" />
          </a>
        ) : (
          <div className="flex items-center justify-center h-20 rounded-lg border border-dashed border-white/15 text-xs text-neutral-500">
            No Adsterra publisher code configured yet. Add your real dashboard snippet in Admin.
          </div>
        )}
      </div>
    </aside>
  );
}
