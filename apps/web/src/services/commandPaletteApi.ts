export type SearchCategory = 'Decisions' | 'Documents' | 'Action Items' | 'Calls';

export interface SearchResultItem {
  id: string;
  title: string;
  category: SearchCategory;
  subtitle: string;
  badge?: string;
  badgeColor?: string;
  targetWorkspace: 'decisions' | 'knowledge' | 'calls' | 'architecture' | 'thinktank' | 'onboarding';
  targetId?: string;
  metadata?: Record<string, any>;
}

export interface SearchResultGroup {
  category: SearchCategory;
  items: SearchResultItem[];
}

export const commandPaletteApi = {
  async searchFederated(query: string, signal: AbortSignal): Promise<SearchResultGroup[]> {
    const profile = JSON.parse(localStorage.getItem('tars_current_user_profile') || '{}');
    const response = await fetch('/api/lookup', {
      method: 'POST', signal, headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({query: query.trim(), role: profile.role, company: profile.company_name || ''}),
    });
    if (!response.ok) throw new Error('Search unavailable');
    return response.json();
  },
};
