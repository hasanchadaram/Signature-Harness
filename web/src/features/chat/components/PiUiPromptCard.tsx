import { useState } from 'react';
import type { FormEvent } from 'react';
import type { PiUiPrompt, PiUiPromptResponse } from '@/core/domain/chat';
import { Button } from '@/shared/ui/Button';

export interface PiUiPromptCardProps {
  prompt: PiUiPrompt;
  onRespond: (response: PiUiPromptResponse) => Promise<void>;
}

export function PiUiPromptCard({ prompt, onRespond }: PiUiPromptCardProps) {
  const [textValue, setTextValue] = useState(
    prompt.method === 'editor' ? (prompt.prefill ?? '') : '',
  );
  const [submitting, setSubmitting] = useState(false);

  async function submit(response: PiUiPromptResponse) {
    setSubmitting(true);
    try {
      await onRespond(response);
    } finally {
      setSubmitting(false);
    }
  }

  function handleFormSubmit(event: FormEvent) {
    event.preventDefault();
    void submit({ promptId: prompt.id, value: textValue });
  }

  return (
    <div
      role="region"
      aria-label={`Extension prompt: ${prompt.title}`}
      className="mx-auto mb-2 w-full max-w-3xl rounded-2xl border border-accent-border bg-surface p-4"
    >
      <p className="font-mono text-[10px] uppercase tracking-wider text-accent">
        Pi Extension Prompt
      </p>
      <h3 className="mt-0.5 text-sm font-semibold text-ink-primary">{prompt.title}</h3>

      {prompt.method === 'confirm' && (
        <div className="mt-2 space-y-3">
          {prompt.message && <p className="text-xs text-ink-secondary">{prompt.message}</p>}
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={submitting}
              onClick={() => void submit({ promptId: prompt.id, confirmed: false })}
            >
              No
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={submitting}
              onClick={() => void submit({ promptId: prompt.id, confirmed: true })}
            >
              Yes
            </Button>
          </div>
        </div>
      )}

      {prompt.method === 'select' && (
        <div className="mt-2.5 flex flex-wrap gap-2">
          {prompt.options.map((opt) => (
            <Button
              key={opt}
              size="sm"
              variant="secondary"
              disabled={submitting}
              onClick={() => void submit({ promptId: prompt.id, value: opt })}
            >
              {opt}
            </Button>
          ))}
          <Button
            size="sm"
            variant="ghost"
            disabled={submitting}
            onClick={() => void submit({ promptId: prompt.id, cancelled: true })}
          >
            Cancel
          </Button>
        </div>
      )}

      {(prompt.method === 'input' || prompt.method === 'editor') && (
        <form onSubmit={(e) => void handleFormSubmit(e)} className="mt-2.5 space-y-2.5">
          {prompt.method === 'editor' ? (
            <textarea
              rows={4}
              value={textValue}
              onChange={(e) => setTextValue(e.target.value)}
              aria-label={prompt.title}
              className="w-full rounded-xl border border-border-default bg-well p-2.5 font-mono text-xs text-ink-primary outline-none focus:border-accent-border"
            />
          ) : (
            <input
              type="text"
              value={textValue}
              placeholder={prompt.placeholder}
              onChange={(e) => setTextValue(e.target.value)}
              aria-label={prompt.title}
              className="w-full rounded-xl border border-border-default bg-well px-3 py-2 text-xs text-ink-primary outline-none focus:border-accent-border"
            />
          )}
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="ghost"
              disabled={submitting}
              onClick={() => void submit({ promptId: prompt.id, cancelled: true })}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" variant="primary" disabled={submitting}>
              Submit
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
