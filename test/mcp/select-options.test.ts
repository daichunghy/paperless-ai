import { describe, expect, it } from 'vitest';
import { TOOLS, type ToolContext } from '../../src/server/mcp/tools.js';

function fixture(withLegacyPlaceholders = true): ToolContext {
  const options = [
    'Draft',
    { id: 'review', label: 'In review' },
    { id: 4, label: 'Filed' },
    ...(withLegacyPlaceholders ? [null, { id: 'missing-label' }, { label: 'Missing id' }] : []),
  ];
  const doc = {
    id: 42,
    title: 'Example document',
    tags: [7],
    custom_fields: [{ field: 1, value: true }, { field: 2, value: 4 }, { field: 3, value: 'Draft' }, { field: 4, value: 'unmapped' }],
  };
  const customFields = [
    { id: 1, name: 'Reviewed', data_type: 'boolean', extra_data: { select_options: withLegacyPlaceholders ? [null] : [] } },
    { id: 2, name: 'Stage', data_type: 'select', extra_data: { select_options: options } },
    { id: 3, name: 'Status', data_type: 'select', extra_data: { select_options: options } },
    { id: 4, name: 'Folder', data_type: 'select', extra_data: { select_options: options } },
  ];
  const view = {
    metadataScopes: async () => [null],
    getDocument: async () => doc,
    queryDocuments: async () => ({ count: 1, results: [doc], nextCursor: null }),
  };
  return {
    ctx: {
      backend: () => view,
      metadata: () => ({ snapshot: async () => ({ tags: [{ id: 7, name: 'Sample', document_count: 1 }], correspondents: [], documentTypes: [], customFields }) }),
      archive: () => ({ capabilities: { libraries: false } }),
      documentLink: () => '/documents/42/',
    },
    scope: { principal: { kind: 'user', userId: 1, username: 'reader', role: 'member', via: 'apiKey' }, libraries: null, scopes: new Set(['mcp', 'read']) },
  } as unknown as ToolContext;
}

function run(name: string, args: Record<string, unknown>, context = fixture()): Promise<unknown> {
  const tool = TOOLS.find((tool) => tool.name === name)!;
  return tool.run(tool.input.parse(args), context);
}

describe('MCP read tools with archive select-option metadata', () => {
  it('lists tags even when an unrelated boolean field has a null option placeholder', async () => {
    await expect(run('list_labels', { kind: 'tags' })).resolves.toEqual({ total: 1, items: [{ id: 7, name: 'Sample', documents: 1 }] });
  });

  it('lists only usable custom-field options without dropping legacy strings or changing their order', async () => {
    const result = await run('list_labels', { kind: 'custom_fields' }) as { items: { id: number; options?: string[] }[] };
    expect(result.items.find((field) => field.id === 1)?.options).toBeUndefined();
    expect(result.items.find((field) => field.id === 2)?.options).toEqual(['Draft', 'In review', 'Filed']);
  });

  it('returns a document search summary when that archive metadata is present', async () => {
    await expect(run('search_documents', { query: 'example' })).resolves.toMatchObject({
      total: 1, documents: [{ id: 42, title: 'Example document', tags: ['Sample'] }], next_cursor: null,
    });
  });

  it('resolves valid select labels and leaves unknown values unchanged on document reads', async () => {
    await expect(run('get_document', { id: 42, include_text: false })).resolves.toMatchObject({ custom_fields: [
      { name: 'Reviewed', type: 'boolean', value: true },
      { name: 'Stage', type: 'select', value: 'Filed' },
      { name: 'Status', type: 'select', value: 'Draft' },
      { name: 'Folder', type: 'select', value: 'unmapped' },
    ] });
  });

  it('keeps the same read results when every option is valid', async () => {
    const valid = fixture(false);
    await expect(run('list_labels', { kind: 'custom_fields' }, valid)).resolves.toMatchObject({
      items: expect.arrayContaining([{ id: 2, name: 'Stage', type: 'select', options: ['Draft', 'In review', 'Filed'] }]),
    });
    await expect(run('get_document', { id: 42 }, valid)).resolves.toMatchObject({
      custom_fields: expect.arrayContaining([{ name: 'Stage', type: 'select', value: 'Filed' }]),
    });
  });
});
