import { useCallback, useEffect, useRef, useState } from 'react';
import {
  answerVoiceCommand,
  getVoiceKey,
  speakText,
  transcribeAudio,
  VoiceError,
} from '../services/voice';
import type { VoiceState } from '../types';

export interface VoiceHook {
  state: VoiceState;
  /** Last status line shown under the mic (mirrors v18 `ndVoiceStatus`). */
  status: string;
  /** Last recognised utterance, if any. */
  lastHeard: string;
  /** Last spoken reply, if any. */
  lastReply: string;
  /** Tap to start recording; tap again to stop (v18 behaviour). */
  toggleRecording: () => void;
  stopSpeaking: () => void;
  /**
   * Answer a typed/quick-command string with no microphone and no Groq key
   * (v18 quick-command chips call `ndHandleVoiceCommand` directly). Shows
   * the reply in `status` (the `#ndCmdResp` line) and fires `onCommand`
   * for navigation / low-stock flash, exactly like a spoken command.
   * No TTS: v18 chips never spoke the reply.
   */
  runTextCommand: (text: string) => void;
  /** Whether a Groq key is saved in this browser. */
  hasKey: boolean;
  /** Ask the layout to open the Voice API key modal. */
  requestKey: () => void;
}

/**
 * Mic recording with MediaRecorder/getUserMedia (ported from v18 script 2).
 * Flow: Idle → Listening (tap mic) → tap again to stop → Processing
 * (Whisper) → Recognized → Completed (Orpheus speaks the reply) / Failed.
 * States 'Clarification' / 'Confirmation' / 'Executing' exist in the
 * VoiceState type for the master spec but are not driven by this flow yet.
 */
export function useVoice(options: {
  languageHint?: string;
  onCommand?: (reply: string, navigateTo?: string, flashLowStock?: boolean) => void;
  onNeedKey?: () => void;
} = {}): VoiceHook {
  const { languageHint = '', onCommand, onNeedKey } = options;
  const [state, setState] = useState<VoiceState>('Idle');
  const [status, setStatus] = useState('');
  const [lastHeard, setLastHeard] = useState('');
  const [lastReply, setLastReply] = useState('');
  const [hasKey, setHasKey] = useState(() => getVoiceKey().length > 0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const busyRef = useRef(false);
  const stopSpeakRef = useRef<(() => void) | null>(null);
  const onCommandRef = useRef(onCommand);
  const onNeedKeyRef = useRef(onNeedKey);
  onCommandRef.current = onCommand;
  onNeedKeyRef.current = onNeedKey;

  const stopSpeaking = useCallback(() => {
    stopSpeakRef.current?.();
    stopSpeakRef.current = null;
  }, []);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(
    () => () => {
      stopSpeaking();
      stopStream();
      if (recorderRef.current && busyRef.current) {
        try {
          recorderRef.current.stop();
        } catch {
          // Already stopped.
        }
      }
    },
    [stopSpeaking, stopStream],
  );

  const finishRecording = useCallback(
    async () => {
      const blob = new Blob(chunksRef.current, {
        type: recorderRef.current?.mimeType || 'audio/webm',
      });
      chunksRef.current = [];
      if (!blob.size) {
        setState('Failed');
        setStatus('I did not hear anything. Tap the mic and try again.');
        return;
      }
      setState('Processing');
      setStatus('Heard you — working on it…');
      const result = await transcribeAudio(blob, languageHint);
      if (!result.ok) {
        setState('Failed');
        setStatus(result.error.message + ' Check your connection and try again.');
        if (result.error instanceof VoiceError && result.error.kind === 'unauthorized') {
          onNeedKeyRef.current?.();
        }
        return;
      }
      const text = result.value;
      setLastHeard(text);
      setState('Recognized');
      const outcome = answerVoiceCommand(text);
      setLastReply(outcome.reply);
      setStatus(`You said: “${text}” — ${outcome.reply}`);
      setState('Completed');
      onCommandRef.current?.(outcome.reply, outcome.navigateTo, outcome.flashLowStock);
      // Speak the reply (best-effort — a TTS failure must not fail the command).
      const spoken = await speakText(outcome.reply);
      if (spoken.ok) stopSpeakRef.current = spoken.value.stop;
    },
    [languageHint],
  );

  const startRecording = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setState('Failed');
      setStatus('Microphone is not available in this browser. Try Chrome on your computer.');
      return;
    }
    const key = getVoiceKey();
    if (!key) {
      setState('Failed');
      setStatus('Add your Groq API key to use the voice assistant.');
      onNeedKeyRef.current?.();
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setState('Failed');
      setStatus('Microphone access was blocked. Allow the microphone in Chrome and tap the mic again.');
      return;
    }
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream);
    } catch {
      setState('Failed');
      setStatus('Recording is not supported in this browser.');
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    stopSpeaking();
    streamRef.current = stream;
    recorderRef.current = recorder;
    chunksRef.current = [];
    busyRef.current = true;
    setState('Listening');
    setStatus('Listening… tap the mic again to stop.');
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size) chunksRef.current.push(ev.data);
    };
    recorder.onstop = () => {
      busyRef.current = false;
      stopStream();
      void finishRecording();
    };
    recorder.start();
  }, [finishRecording, stopSpeaking, stopStream]);

  const toggleRecording = useCallback(() => {
    stopSpeaking();
    if (busyRef.current && recorderRef.current) {
      try {
        recorderRef.current.stop();
      } catch {
        // Already stopped.
      }
      return;
    }
    setHasKey(getVoiceKey().length > 0);
    void startRecording();
  }, [startRecording, stopSpeaking]);

  const requestKey = useCallback(() => {
    onNeedKeyRef.current?.();
  }, []);

  const runTextCommand = useCallback((text: string) => {
    stopSpeaking();
    const outcome = answerVoiceCommand(text);
    setLastHeard(text);
    setLastReply(outcome.reply);
    setStatus(outcome.reply);
    setState('Completed');
    onCommandRef.current?.(outcome.reply, outcome.navigateTo, outcome.flashLowStock);
  }, [stopSpeaking]);

  return {
    state,
    status,
    lastHeard,
    lastReply,
    toggleRecording,
    stopSpeaking,
    runTextCommand,
    hasKey,
    requestKey,
  };
}
