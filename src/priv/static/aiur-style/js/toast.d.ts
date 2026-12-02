export type ToastTone = 'accent' | 'good' | 'attention' | 'blocking';
export interface ToastOptions {
    tone?: ToastTone;
    /** Milliseconds before the toast removes itself; 0 keeps it until dismissed. */
    timeout?: number;
    /** Region to append to; created on document.body when absent. */
    region?: HTMLElement;
}
/** Show a transient message; returns a function that dismisses it. */
export declare function showToast(message: string, { tone, timeout, region: target }?: ToastOptions): () => void;
