/// <reference types="chrome" />
// Result window for right-click lookups where the in-page card can't be used (e.g. PDFs)
import { createRoot } from 'react-dom/client';
import './content.css';
import { ErrorView, ExplanationView, LoadingView } from './ExplanationView';
import { requestExplanation, type ExplanationResponse } from './explanation';

const root = createRoot(document.getElementById('root')!);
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
