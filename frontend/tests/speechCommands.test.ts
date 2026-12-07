import { describe, expect, it } from 'vitest';
import { isSpeechRecognitionSupported, matchVoiceCommand } from '@/input/speechCommands';

describe('speechCommands', () => {
  it('matches trimmed lowercase command substrings and ignores unrelated phrases', () => {
    expect(matchVoiceCommand('  CLEAR lines  ')).toBe('clear');
    expect(matchVoiceCommand('please undo last')).toBe('undo');
    expect(matchVoiceCommand('Start Record')).toBe('record');
    expect(matchVoiceCommand('stop now')).toBe('stop');
    expect(matchVoiceCommand('   ')).toBeNull();
    expect(matchVoiceCommand('hello world')).toBeNull();
  });

  it('feature-detects missing Web Speech API cleanly in Node environment', () => {
    expect(isSpeechRecognitionSupported()).toBe(false);
  });
});
