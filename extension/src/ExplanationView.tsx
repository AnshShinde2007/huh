/// <reference types="chrome" />
// Card contents shared by the in-page card (content.tsx) and the result window (explain.tsx)
import { useEffect, useId, useState } from 'react';
import { Area, AreaChart, ResponsiveContainer, YAxis } from 'recharts';
import type { CompanyInfo, StockInfo } from './company';
import { hasStockGraph, isCompany, isPerson, isStockIndex, speak, toSpokenWord, type ExplanationResponse } from './explanation';
import type { PersonInfo } from './wiki';

export function LoadingView() {
  return (
    <div className="huh-skeleton">
      <div className="huh-shimmer huh-skeleton-title"></div>
      <div className="huh-shimmer huh-skeleton-badge"></div>
      <div className="huh-shimmer huh-skeleton-desc-1"></div>
      <div className="huh-shimmer huh-skeleton-desc-2"></div>
      <div className="huh-shimmer huh-skeleton-desc-3"></div>
    </div>
  );
}

export function ErrorView({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="huh-error-container">
      <div className="huh-error-icon">⚠️</div>
      <div className="huh-error-text">{message}</div>
      <button className="huh-retry-btn" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}

// Decorative background for the header. StockPrice says the same thing in text.
function StockChart({ stock }: { stock: StockInfo }) {
  const gradientId = useId();
  return (
    <div className={`huh-stock-chart ${trendClass(stock)}`} aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={stock.points.map((price) => ({ price }))} margin={{ top: 12, right: 0, bottom: 2, left: 0 }} accessibilityLayer={false}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity={0.35} />
              <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
            </linearGradient>
          </defs>
          <YAxis hide domain={['dataMin', 'dataMax']} />
          <Area
            type="monotone"
            dataKey="price"
            stroke="currentColor"
            strokeWidth={2}
            fill={`url(#${gradientId})`}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

const trendClass = (stock: StockInfo) => (stock.changePercent >= 0 ? 'huh-stock-up' : 'huh-stock-down');

function StockPrice({ stock }: { stock: StockInfo }) {
  const { symbol, price, changePercent, url } = stock;
  return (
    <a className="huh-stock-price" href={url} target="_blank" rel="noopener noreferrer" draggable={false} title={`${symbol} on Yahoo Finance`}>
      {price}
      <span className="huh-stock-caption">
        {symbol} &middot; 1M{' '}
        <span className={trendClass(stock)}>
          {changePercent >= 0 ? '+' : '−'}{Math.abs(changePercent).toFixed(1)}%
        </span>
      </span>
    </a>
  );
}

interface ExplanationViewProps {
  explanation: ExplanationResponse;
  text: string;
  context: string;
  cached: boolean;
}

export function ExplanationView({ explanation, text, context, cached }: ExplanationViewProps) {
  const [placeError, setPlaceError] = useState('');
  const [placeLoading, setPlaceLoading] = useState(false);
  const [details, setDetails] = useState<PersonInfo | CompanyInfo | null>(null);
  const isIndex = isStockIndex(explanation);
  const hasDetails = isPerson(explanation) || hasStockGraph(explanation);
  const [detailsLoading, setDetailsLoading] = useState(hasDetails);
  const stock = details && 'stock' in details ? details.stock : null;
  const spokenWord = toSpokenWord(text);

  const lookupPlace = () => {
    setPlaceLoading(true);
    setPlaceError('');
    const title = (explanation.title || text).trim();
    const query = `${title} ${context}`.trim();
    chrome.runtime.sendMessage({ type: 'LOOKUP_PLACE', payload: { query, fallbackQuery: title } }, (response) => {
      setPlaceLoading(false);
      if (chrome.runtime.lastError || !response?.success) {
        setPlaceError(response?.error || chrome.runtime.lastError?.message || 'Place lookup failed.');
      }
    });
  };

  // People and companies get a photo and wiki link, listed companies and indexes a price,
  // loaded after the text so it isn't held up
  useEffect(() => {
    if (!isPerson(explanation) && !hasStockGraph(explanation)) return;

    let stale = false;
    const { title, subtitle, description } = explanation;
    const load = async () => {
      let info: PersonInfo | CompanyInfo | null = null;
      try {
        const response = await chrome.runtime.sendMessage({
          type: isPerson(explanation) ? 'LOOKUP_PERSON' : isStockIndex(explanation) ? 'LOOKUP_INDEX' : 'LOOKUP_COMPANY',
          payload: { title, subtitle, description },
        });
        if (response?.success) info = response.data;
      } catch {
        // Show the card without a photo or link
      }
      if (stale) return;
      setDetails(info);
      setDetailsLoading(false);
    };
    load();
    return () => { stale = true; };
  }, [explanation]);

  return (
    <>
      <div className={`huh-header ${(detailsLoading && !isIndex) || details?.photo ? 'huh-header-photo' : ''} ${stock ? 'huh-header-stock' : ''}`}>
        {detailsLoading && !isIndex && <div className="huh-photo huh-shimmer"></div>}
        {details?.photo && (
          <img
            className={`huh-photo ${isCompany(explanation) ? 'huh-logo' : ''}`}
            src={details.photo}
            alt={explanation.title}
            draggable={false}
            onError={() => setDetails({ ...details, photo: null })}
          />
        )}
        <div className={`huh-heading ${stock ? 'huh-heading-stock' : ''}`}>
          {stock && <StockChart stock={stock} />}
          <div className="huh-title-row">
            <div className="huh-title">{explanation.title}</div>
            {stock && <StockPrice stock={stock} />}
          </div>
          {spokenWord && (
            <div className="huh-pronunciation">
              {/* Name the word when the title is something longer, e.g. a full name */}
              {spokenWord.toLowerCase() !== explanation.title?.toLowerCase() && <span>{spokenWord}</span>}
              {explanation.pronunciation && (
                <span className="huh-ipa">/{explanation.pronunciation}/</span>
              )}
              {'speechSynthesis' in window && (
                <button
                  className="huh-speak-btn"
                  onClick={() => speak(spokenWord)}
                  aria-label={`Listen to ${spokenWord}`}
                  title="Listen"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M11 5 6 9H2v6h4l5 4z" fill="currentColor" />
                    <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
                  </svg>
                </button>
              )}
            </div>
          )}
          <div className="huh-meta">
            {hasDetails && explanation.subtitle ? (
              <span className="huh-subtitle">{explanation.subtitle}</span>
            ) : (
              <>
                <span className="huh-type-badge">{explanation.type}</span>
                {explanation.subtitle && (
                  <span className="huh-subtitle">&middot; {explanation.subtitle}</span>
                )}
              </>
            )}
            {details?.wikiUrl && (
              <a className="huh-wiki-link" href={details.wikiUrl} target="_blank" rel="noopener noreferrer">
                wiki
              </a>
            )}
          </div>
        </div>
      </div>
      
      <div className="huh-divider"></div>
      
      <div className="huh-description">
        {explanation.description}
      </div>

      {explanation.isAplace && (
        <>
          <button className="huh-place-btn" onClick={lookupPlace} disabled={placeLoading}>
            {placeLoading ? 'Opening Maps…' : 'Open in Google Maps'}
          </button>
          {placeError && <div className="huh-place-error">{placeError}</div>}
        </>
      )}
      
      {cached && (
        <div className="huh-footer">
          Instant Cache Hit
        </div>
      )}
    </>
  );
}
