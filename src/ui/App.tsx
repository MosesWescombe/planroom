import { useEffect } from 'react';
import { useSyncExternalStoreWithSelector } from 'use-sync-external-store/with-selector';
import { pagePhase } from '../shared/derive';
import { currentRound, reviewStage } from '../shared/review';
import { PlanBrowser } from './components/PlanSwitcher';
import { Shell, tabForPhase } from './components/Shell';
import { NotAnswering, VersionMismatch } from './connection';
import { tabForStage } from './review/ReviewTabs';
import { keepScroll } from './scrollKeeper';
import { StoreContext, type ViewStore } from './store';
import { UiProvider } from './ui';

/** The page: waits for the first snapshot, then renders the shell over the store, or the plan browser when it is one. */
export function App({ store }: { store: ViewStore }) {
    const changeId = useSyncExternalStoreWithSelector(store.subscribe, store.getView, undefined, (view) => view?.changeId);
    const browsing = useSyncExternalStoreWithSelector(store.subscribe, store.getBrowsing, undefined, (value) => value);
    useEffect(() => keepScroll(store, () => document.getElementById('main')), [store]);
    // A plan's page keeps its own title, with its unread replies, in the shell.
    useEffect(() => {
        if (browsing) document.title = 'Plans · Planroom';
    }, [browsing]);
    const view = store.getView();
    return (
        <StoreContext.Provider value={store}>
            {browsing ? (
                <UiProvider initialTab="interrogate">
                    <VersionMismatch />
                    <PlanBrowser />
                </UiProvider>
            ) : changeId && view ? (
                <UiProvider
                    inUrl={view.kind === 'review'}
                    initialTab={
                        view.kind === 'review'
                            ? tabForStage(reviewStage(view), view.review ? currentRound(view.review).technique : undefined)
                            : tabForPhase(pagePhase(view))
                    }
                >
                    <Shell />
                </UiProvider>
            ) : (
                <div className="loading">
                    <NotAnswering />
                    <span role="status">Connecting to Planroom…</span>
                </div>
            )}
        </StoreContext.Provider>
    );
}
