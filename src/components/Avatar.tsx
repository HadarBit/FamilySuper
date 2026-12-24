// Animal faces from Noto Emoji (Apache 2.0), see public/avatars/LICENSE.txt.
import { AVATARS } from '@/lib/logic';

export function Avatar({ kind, size = 40, title }: { kind: string; size?: number; title?: string }) {
  const a = AVATARS.find((x) => x.kind === kind) ?? AVATARS[0];
  return (
    <span className="avatar" style={{ width: size, height: size, background: a.bg }} role="img" aria-label={title ?? a.label}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/avatars/${a.kind}.svg`} alt="" width={Math.round(size * 0.72)} height={Math.round(size * 0.72)} draggable={false} />
    </span>
  );
}
