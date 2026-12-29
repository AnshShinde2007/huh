/// <reference types="chrome" />
// Card contents shared by the in-page card (content.tsx) and the result window (explain.tsx)
import { useEffect, useState } from 'react';
import { isPerson, speak, toSpokenWord, type ExplanationResponse } from './explanation';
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

interface ExplanationViewProps {
  explanation: ExplanationResponse;
  text: string;
  context: string;
  cached: boolean;
}

export function ExplanationView({ explanation, text, context, cached }: ExplanationViewProps) {
  const [placeError, setPlaceError] = useState('');
  const [placeLoading, setPlaceLoading] = useState(false);
  const [person, setPerson] = useState<PersonInfo | null>(null);
  const [personLoading, setPersonLoading] = useState(isPerson(explanation));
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

  // People get a photo and wiki link, loaded after the text so it isn't held up
  useEffect(() => {
    if (!isPerson(explanation)) return;

    let stale = false;
    const { title, subtitle, description } = explanation;
    const load = async () => {
      let info: PersonInfo | null = null;
      try {
        const response = await chrome.runtime.sendMessage({
          type: 'LOOKUP_PERSON',
          payload: { title, subtitle, description },
        });
        if (response?.success) info = response.data;
      } catch {
        // Show the card without a photo or link
      }
      if (stale) return;
      setPerson(info);
      setPersonLoading(false);
    };
    load();
    return () => { stale = true; };
  }, [explanation]);

  return (
    <>
      <div className={`huh-header ${personLoading || person?.photo ? 'huh-header-person' : ''}`}>
        {personLoading && <div className="huh-photo huh-shimmer"></div>}
        {person?.photo && (
          <img
            className="huh-photo"
            src={person.photo}
            alt={explanation.title}
            draggable={false}
            onError={() => setPerson({ ...person, photo: null })}
          />
        )}
        <div className="huh-heading">
          <div className="huh-title">{explanation.title}</div>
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
            {isPerson(explanation) && explanation.subtitle ? (
              <span className="huh-subtitle">{explanation.subtitle}</span>
            ) : (
              <>
                <span className="huh-type-badge">{explanation.type}</span>
                {explanation.subtitle && (
                  <span className="huh-subtitle">&middot; {explanation.subtitle}</span>
                )}
              </>
            )}
            {person && (
              <a className="huh-wiki-link" href={person.wikiUrl} target="_blank" rel="noopener noreferrer">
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
