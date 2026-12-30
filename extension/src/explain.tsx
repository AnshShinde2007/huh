/// <reference types="chrome" />
// Result window for right-click lookups where the in-page card can't be used (e.g. PDFs)
import { createRoot } from 'react-dom/client';
import './content.css';
import { ErrorView, ExplanationView, LoadingView } from './ExplanationView';
import { requestExplanation, type ExplanationResponse } from './explanation';

const container = document.getElementById('root')!;
const root = createRoot(container);

// Keep the window as tall as the card, which grows when the result or a photo loads.
// Sizes update in steps while a window opens or resizes, so only act once they hold still:
// correcting from a half-updated size makes the window grow a little each time.
let latestFit = 0;
async function fitWindow() {
  const fit = ++latestFit;
  const { id } = await chrome.windows.getCurrent();
  let previous = '';
  for (let check = 0; check < 20 && id !== undefined && fit === latestFit; check++) {
    const sizes = [window.outerWidth, window.outerHeight, window.innerWidth, window.innerHeight].join();
    if (sizes === previous) {
      // 2px spare: display scaling can round the size down
      const wanted = Math.ceil(container.getBoundingClientRect().height) + 2;
      const height = Math.min(wanted + window.outerHeight - window.innerHeight, screen.availHeight);
      if (Math.abs(height - window.outerHeight) > 2) {
        await chrome.windows.update(id, { height });
      }
    }
    previous = sizes;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
new ResizeObserver(fitWindow).observe(container);

const render = (view: React.ReactNode) => root.render(<div className="huh-card">{view}</div>);

async function lookup() {
  render(<LoadingView />);
  let result: { data: ExplanationResponse; cached: boolean };
  let text = '';
  let context = '';
  try {
    const key = `lookup:${new URLSearchParams(location.search).get('id')}`;
    const saved = (await chrome.storage.session.get(key))[key];
    if (!saved) throw new Error('This lookup has expired. Select the text and try again.');
    ({ text, context } = saved);
    result = await requestExplanation(text, context);
  } catch (err) {
    render(<ErrorView message={err instanceof Error ? err.message : 'Lookup failed.'} onRetry={lookup} />);
    return;
  }
  render(<ExplanationView explanation={result.data} text={text} context={context} cached={result.cached} />);
}

lookup();
