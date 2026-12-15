export type PiThinkingLevel = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export type PiStreamingBehavior = 'steer' | 'followUp';

export interface PiRuntimeInfo {
  available: boolean;
  version: string | null;
  executable: string | null;
  agentDir: string;
  sessionDir: string;
  defaultWorkspace: string;
  error?: string;
}

export interface PiSlashCommand {
  name: string;
  description: string;
  source: 'extension' | 'prompt' | 'skill';
}

export interface PiStatusEntry {
  key: string;
  text: string | undefined;
}

export interface PiWidgetEntry {
  key: string;
  lines: string[] | undefined;
  placement?: 'aboveEditor' | 'belowEditor';
}

export interface PiQueueState {
  steering: string[];
  followUp: string[];
}
