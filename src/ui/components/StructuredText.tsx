interface StructuredTextProps {
  text: string;
  className?: string;
  muted?: boolean;
  dotColor?: string;
  compact?: boolean;
}

/**
 * Splits dense analytical prose into scannable points or Key: Value pairs
 * instead of rendering an unbroken paragraph wall.
 */
export function splitStructuredLines(raw: string): string[] {
  const cleaned = raw.trim();
  if (!cleaned) return [];

  // Prefer explicit newlines or semicolons first
  if (/[\n;]/.test(cleaned)) {
    const parts = cleaned
      .split(/\r?\n+|;\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 1) return parts;
  }

  // Split multi-sentence text cleanly while preserving decimals and URLs
  const sentences = cleaned
    .split(/(?<=[.!?])\s+(?=[A-Z0-9₹$])/)
    .map((s) => s.trim())
    .filter(Boolean);

  return sentences.length > 1 ? sentences : [cleaned];
}

function renderPoint(line: string) {
  const colonIdx = line.indexOf(':');
  // Highlight short prefix keys like "Math discrepancy: ..." or "Next step: ..."
  if (colonIdx > 1 && colonIdx < 32 && !/^https?$/i.test(line.slice(0, colonIdx))) {
    const label = line.slice(0, colonIdx).trim();
    const rest = line.slice(colonIdx + 1).trim();
    if (rest) {
      return (
        <>
          <span className="font-semibold" style={{ color: 'var(--text-main)' }}>
            {label}:
          </span>{' '}
          <span>{rest}</span>
        </>
      );
    }
  }
  return line;
}

export function StructuredText({
  text,
  className = 'text-xs leading-relaxed',
  muted = true,
  dotColor = 'var(--accent)',
  compact = false,
}: StructuredTextProps) {
  const parts = splitStructuredLines(text);
  if (parts.length === 0) return null;

  const textStyle = muted ? { color: 'var(--text-muted)' } : undefined;

  if (parts.length === 1) {
    return (
      <div className={`flex items-start gap-2 ${className}`} style={textStyle}>
        <span
          className="w-1.5 h-1.5 rounded-full shrink-0 mt-[0.42rem]"
          style={{ backgroundColor: dotColor }}
        />
        <span className="min-w-0 flex-1">{renderPoint(parts[0])}</span>
      </div>
    );
  }

  return (
    <ul className={`${compact ? 'space-y-1' : 'space-y-1.5'} ${className}`} style={textStyle}>
      {parts.map((part, idx) => (
        <li key={idx} className="flex items-start gap-2">
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0 mt-[0.42rem]"
            style={{ backgroundColor: dotColor }}
          />
          <span className="min-w-0 flex-1">{renderPoint(part)}</span>
        </li>
      ))}
    </ul>
  );
}
