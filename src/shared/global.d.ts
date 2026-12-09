import type { SqueezeliteJrApi } from './types';

declare global {
  interface Window {
    squeezeliteJr?: SqueezeliteJrApi;
  }

  interface ElectronWebViewElement extends HTMLElement {
    src: string;
    partition?: string;
    allowpopups?: boolean;
    reload: () => void;
    reloadIgnoringCache: () => void;
    goBack: () => void;
    goForward: () => void;
    canGoBack: () => boolean;
    canGoForward: () => boolean;
    setZoomFactor: (factor: number) => void;
    getZoomFactor: () => number;
    getURL: () => string;
    openDevTools: () => void;
    isLoading: () => boolean;
  }

  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace React {
    // eslint-disable-next-line @typescript-eslint/no-namespace
    namespace JSX {
      interface IntrinsicElements {
        webview: React.DetailedHTMLProps<
          React.HTMLAttributes<ElectronWebViewElement> & {
            src?: string;
            partition?: string;
            allowpopups?: string;
            webpreferences?: string;
          },
          ElectronWebViewElement
        >;
      }
    }
  }
}

export {};
