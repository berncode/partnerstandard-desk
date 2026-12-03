import type { AgentGrant } from '@partner-desk/platform';
import { describe, expect, it } from 'vitest';
import type { CrmPanelConnection } from './crm-data';
import {
  apiStatus, assistantName, assistantOf, assistantStatus, builtInRows, crmLocked, crmRowStatus, hashTarget, rowAction, stepOne, throughTools,
} from './integrations-model';

const hub = (status: CrmPanelConnection['status'], matched = true): CrmPanelConnection => ({ kind: 'hubspot', baseUrl: '', keyLast4: '1234', status, matched });
const agent = (appName: string, level: AgentGrant['level']): AgentGrant => ({ clientId: appName, appName, level, allowedAt: '2026-12-01T00:00:00Z', lastUsedAt: null });

describe('the integrations page’s rules', () => {
  it('puts an assistant on its row by the name it registered with', () => {
    expect(['Claude', 'Claude Code (partner-desk)', 'claude.ai'].map(assistantOf)).toEqual(['claude', 'claude', 'claude']);
    expect(['ChatGPT', 'OpenAI Codex'].map(assistantOf)).toEqual(['chatgpt', 'chatgpt']);
    expect(['', 'Cursor', '  '].map(assistantOf)).toEqual(['another-assistant', 'another-assistant', 'another-assistant']);
    expect(['Gemini', 'Google Gemini'].map(assistantOf)).toEqual(['gemini', 'gemini']);
    expect(['Grok', 'grok.com', 'xAI Grok'].map(assistantOf)).toEqual(['grok', 'grok', 'grok']);
    expect(['Grok Bot', 'GrokBot', 'grok-bot (work)'].map(assistantOf)).toEqual(['grok-bot', 'grok-bot', 'grok-bot']);
    // ngrok is a tunnel, not Grok.
    expect(['ngrok tunnel', 'Grokipedia'].map(assistantOf)).toEqual(['another-assistant', 'another-assistant']);
    expect(assistantName('Google Gemini')).toBe('Gemini');
    expect(assistantName('grok.com')).toBe('Grok');
    expect(assistantName('GrokBot')).toBe('Grok Bot');
    expect(assistantName('')).toBe('your assistant');
    expect(assistantName('Claude Code')).toBe('Claude');
    expect(assistantName('openai codex')).toBe('ChatGPT');
    expect(assistantName('  Cursor ')).toBe('Cursor');
  });

  it('shows Google sign-in and Drive on hosted, the database alone on a company server, sign-in too when it is on', () => {
    expect(builtInRows('google', false)).toEqual(['google-sign-in', 'storage']);
    expect(builtInRows('database', false)).toEqual(['storage']);
    expect(builtInRows('database', true)).toEqual(['google-sign-in', 'storage']);
  });

  it('words each assistant row from the grants', () => {
    expect(assistantStatus(null, 'claude')).toEqual({ kind: 'unavailable', text: 'Can’t be read now', tone: 'danger' });
    expect(assistantStatus([agent('Claude', 'read')], 'claude')).toEqual({ kind: 'on', text: 'Connected', tone: 'brand' });
    expect(assistantStatus([agent('Claude', 'read')], 'chatgpt')).toEqual({ kind: 'nothing', text: 'Not connected', tone: 'neutral' });
    expect(assistantStatus([agent('Cursor', 'read')], 'another-assistant').text).toBe('Connected');
  });

  it('words each CRM row from the one connection', () => {
    expect(crmRowStatus(hub('active'), 'hubspot')).toEqual({ kind: 'on', text: 'Connected', tone: 'brand' });
    expect(crmRowStatus(hub('active', false), 'hubspot')).toEqual({ kind: 'attention', text: 'Finish setting up', tone: 'warn' });
    expect(crmRowStatus(hub('needs_key'), 'hubspot')).toEqual({ kind: 'attention', text: 'Needs a new key', tone: 'warn' });
    expect(crmRowStatus(hub('off'), 'hubspot')).toEqual({ kind: 'off', text: 'Turned off', tone: 'neutral' });
    expect(crmRowStatus(hub('active'), 'twenty')).toEqual({ kind: 'nothing', text: 'Not connected', tone: 'neutral' });
    expect(crmRowStatus(null, 'twenty')).toEqual({ kind: 'nothing', text: 'Not connected', tone: 'neutral' });
    expect(crmRowStatus(undefined, 'twenty')).toEqual({ kind: 'unavailable', text: 'Can’t be read now', tone: 'danger' });
    expect(crmLocked(hub('off'))).toBeNull();
    expect(crmLocked(null)).toBeNull();
    expect(crmLocked(hub('needs_key'))).toBe('hubspot');
    expect(crmLocked(hub('active'))).toBe('hubspot');
  });

  it('counts keys and webhooks, or says none is set up', () => {
    expect(apiStatus({ keys: 2, webhooks: 1 })).toEqual({ kind: 'on', text: '2 keys, 1 webhook', tone: 'brand' });
    expect(apiStatus({ keys: 1, webhooks: 0 })).toEqual({ kind: 'on', text: '1 key', tone: 'brand' });
    expect(apiStatus({ keys: 0, webhooks: 0 })).toEqual({ kind: 'nothing', text: 'Not set up', tone: 'neutral' });
    expect(apiStatus(null)).toEqual({ kind: 'unavailable', text: 'Can’t be read now', tone: 'danger' });
  });

  it('offers Connect while there is nothing yet, Manage once there is, and View to someone who can only look', () => {
    const action = (connection: CrmPanelConnection | null | undefined, canChange = true) => rowAction(crmRowStatus(connection, 'hubspot'), canChange);
    expect(action(null)).toBe('Connect');
    expect(action(hub('active'))).toBe('Manage');
    expect(action(hub('active', false))).toBe('Manage');
    expect(action(hub('needs_key'))).toBe('Manage');
    expect(action(hub('off'))).toBe('Manage');
    expect(rowAction(apiStatus({ keys: 0, webhooks: 0 }), true)).toBe('Connect');
    expect(rowAction(apiStatus({ keys: 1, webhooks: 0 }), true)).toBe('Manage');
    // A status that couldn't be read: its panel says so, and there is nothing to connect from it.
    expect(action(undefined)).toBe('View');
    expect(rowAction(assistantStatus(null, 'claude'), true)).toBe('View');
    expect(rowAction(apiStatus(null), true)).toBe('View');
    // Someone who can't change the tool (a CRM, for a partner manager): View, whatever its status.
    for (const connection of [null, hub('active'), hub('active', false), hub('needs_key'), hub('off'), undefined]) expect(action(connection, false)).toBe('View');
  });

  it('marks step 1 done only at the level the skill needs', () => {
    expect(stepOne([agent('Claude', 'change')], 'change')).toEqual({ state: 'done', assistant: 'Claude' });
    expect(stepOne([agent('ChatGPT', 'read')], 'propose')).toEqual({ state: 'low', level: 'propose' });
    expect(stepOne([agent('ChatGPT', 'read'), agent('Claude', 'propose')], 'propose')).toEqual({ state: 'done', assistant: 'Claude' });
    expect(stepOne([], 'read')).toEqual({ state: 'none' });
    expect(stepOne(null, 'read')).toEqual({ state: 'none' });
  });

  it('leaves out Another CRM while Twenty or HubSpot is connected', () => {
    expect(throughTools(null)).toContain('another-crm');
    expect(throughTools(undefined)).toEqual(['granola', 'orbit', 'web-search', 'another-crm']);
    expect(throughTools({ kind: 'twenty', baseUrl: 'x', keyLast4: '1', status: 'active', matched: true })).not.toContain('another-crm');
    expect(throughTools(hub('off'))).toContain('another-crm');
  });

  it('opens what an old or new link names', () => {
    expect(hashTarget('#crm', null)).toEqual({ open: 'twenty' });
    expect(hashTarget('#crm', hub('off'))).toEqual({ open: 'hubspot' });
    expect(hashTarget('#crm', hub('active'))).toEqual({ open: 'hubspot' });
    expect(hashTarget('#storage', null)).toEqual({ open: 'storage' });
    expect(hashTarget('#agents', null)).toEqual({ scroll: 'assistants' });
    expect(hashTarget('#granola', null)).toEqual({ open: 'granola' });
    expect(hashTarget('#nope', null)).toBeNull();
    expect(hashTarget('', null)).toBeNull();
  });
});
