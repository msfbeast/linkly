import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const mocks = vi.hoisted(() => ({
    links: [] as any[],
    createLink: vi.fn(),
    window: null as any,
    opened: 0,
}));

vi.mock('../CreateLinkModal', () => ({
    default: (props: any) => {
        React.useEffect(() => { if (props.isOpen) mocks.opened++; }, [props.isOpen]);
        if (!props.isOpen) return null;
        mocks.window = props;
        return <div role="dialog" />;
    },
}));
vi.mock('../../contexts/AuthContext', () => {
    const user = { id: 'u1' };
    return { useAuth: () => ({ user }) };
});
vi.mock('../../contexts/TeamContext', () => ({ useTeam: () => ({ currentTeam: null }) }));
vi.mock('../../services/storage/supabaseAdapter', () => ({
    supabaseAdapter: {
        getLinks: async () => [...mocks.links],
        getFolders: async () => [],
        createLink: mocks.createLink,
    },
}));
vi.mock('../../services/aggregatedAnalyticsService', () => ({ aggregatedAnalytics: { getClickChange: async () => null } }));
vi.mock('../../services/realtimeService', () => ({ subscribeToClickEvents: () => () => { }, subscribeToLinkUpdates: () => () => { } }));
vi.mock('../../services/retryService', () => ({ execute: (fn: () => unknown) => fn() }));
vi.mock('../TopNavigation', () => ({ default: () => null }));
vi.mock('../TrialCountdown', () => ({ TrialCountdown: () => null }));
vi.mock('../UpgradeModal', () => ({ UpgradeModal: () => null }));
vi.mock('../LinkCard', () => ({ default: () => null }));
vi.mock('../FolderTree', () => ({ FolderTree: () => null }));
vi.mock('../BulkActionsModal', () => ({ BulkActionsModal: () => null }));
vi.mock('../TagManager', () => ({ TagManager: () => null }));
vi.mock('../../pages/LinkAnalytics', () => ({ default: () => null }));
vi.mock('../../pages/Settings', () => ({ default: () => <p>settings page</p> }));

import DashboardLayout from '../DashboardLayout';

const link = { id: 'l1', shortCode: 'abc', title: 'A link', originalUrl: 'https://example.com', clicks: 0, createdAt: 1, tags: [] };

const openWindowOn = async (path: string, ready: () => Promise<unknown>) => {
    window.history.pushState({}, '', path); // the layout picks its first page from the real address
    render(<MemoryRouter initialEntries={[path]}><DashboardLayout /></MemoryRouter>);
    await ready();
    fireEvent.keyDown(window, { key: 'c' });
};
const linksPage = () => screen.findByRole('heading', { name: 'Links' }, { timeout: 5000 });
const settingsPage = () => screen.findByText('settings page');

describe('the create-link window', () => {
    beforeEach(() => {
        mocks.links = [];
        mocks.window = null;
        mocks.opened = 0;
        mocks.createLink.mockReset().mockImplementation(async (l: any) => { mocks.links.push(l); return l; });
    });

    it('opens once on the Links page and stays open for "Link ready" after the first link', async () => {
        await openWindowOn('/links', linksPage);
        expect(screen.getAllByRole('dialog')).toHaveLength(1);

        await act(() => mocks.window.onCreate(link));

        expect(screen.getByText('1 link')).toBeInTheDocument();
        expect(screen.getAllByRole('dialog')).toHaveLength(1);
        expect(mocks.opened).toBe(1); // the same window, not a fresh empty one
    });

    it('opens once on other pages and stays open for "Link ready"', async () => {
        await openWindowOn('/settings', settingsPage);
        expect(screen.getAllByRole('dialog')).toHaveLength(1);

        await act(() => mocks.window.onCreate(link));

        expect(screen.getAllByRole('dialog')).toHaveLength(1);
        expect(mocks.opened).toBe(1);
    });

    it.each([['/links', linksPage], ['/settings', settingsPage]])('tells the window when saving fails on %s', async (path, ready) => {
        mocks.createLink.mockRejectedValue(new Error('offline'));
        await openWindowOn(path, ready);
        await act(() => expect(mocks.window.onCreate(link)).rejects.toThrow('offline'));
    });
});
