import {useModal} from '../primitives/useModal';
import React, { useState, useEffect, useRef } from 'react';
import { Mic, Square, CheckCircle2, Shield, X, AlertCircle } from 'lucide-react';
import { Spinner } from '../primitives/Spinner';
import { api } from '../../services/client';

interface VoiceMemoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onMemoRecorded: (title: string, durationSec: number, transcript: string, callId: string) => Promise<void>;
}

export const VoiceMemoModal: React.FC<VoiceMemoModalProps> = ({
  isOpen,
  onClose,
  onMemoRecorded,
}) => {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const [done, setDone] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // Timer while recording
  useEffect(() => {
    if (recording) {
      timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [recording]);

  const panel=useModal(isOpen,onClose);
  const session=useRef(0);
  const [pending,setPending]=useState(false);
  const meter=useRef<HTMLDivElement>(null);
  const release=()=>{
    const r=mediaRecorderRef.current;
    if(r) {
      r.onstop=null;
      r.ondataavailable=null;
      if(r.state!=='inactive')try {r.stop()}catch {}
    }
    mediaRecorderRef.current=null;
    streamRef.current?.getTracks().forEach(t=>t.stop());
    streamRef.current=null;
    audioChunksRef.current=[];
  };
  React.useLayoutEffect(()=>{
    if(!isOpen)return;
    setPending(false);setRecording(false);setSeconds(0);
    setTranscribing(false);setDone(false);setTranscript('');setErrorMessage(null);
    return ()=>{session.current++;release()};
  },[isOpen]);

  // Display actual peak levels without routing microphone sound to the speakers.
  useEffect(()=>{
    if(!recording||!streamRef.current||!window.AudioContext)return;
    let ctx:AudioContext|undefined;
    let interval:number|undefined;
    try {
      ctx=new AudioContext();
      const analyser=ctx.createAnalyser();
      analyser.fftSize=1024;
      ctx.createMediaStreamSource(streamRef.current).connect(analyser);
      const data=new Float32Array(analyser.fftSize);
      const levels=Array(48).fill(0);
      interval=window.setInterval(()=>{
        analyser.getFloatTimeDomainData(data);
        levels.shift();
        levels.push(data.reduce((max,x)=>Math.max(max,Math.abs(x)),0));
        const bars=meter.current?.children;
        if(bars)levels.forEach((v,i)=>{(bars[i] as HTMLElement).style.height=(3+33*Math.sqrt(Math.min(1,v)))+'px'});
      },80);
    } catch { /* Recording can continue even without a level meter. */ }
    return ()=>{window.clearInterval(interval);void ctx?.close()};
  },[recording]);

  if (!isOpen) return null;

  const handleStartStop = async () => {
    if(pending||transcribing)return;
    const token=session.current;
    setErrorMessage(null);

    if (!recording) {
      // Check browser MediaDevices support
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setErrorMessage('Microphone recording is not supported in this browser environment.');
        return;
      }

      try {
        setPending(true);
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if(session.current!==token){stream.getTracks().forEach(t=>t.stop());return}
        setPending(false);
        streamRef.current = stream;
        audioChunksRef.current = [];

        // Check supported MIME type
        let mimeType = '';
        if (typeof MediaRecorder !== 'undefined') {
          if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
            mimeType = 'audio/webm;codecs=opus';
          } else if (MediaRecorder.isTypeSupported('audio/webm')) {
            mimeType = 'audio/webm';
          } else if (MediaRecorder.isTypeSupported('audio/mp4')) {
            mimeType = 'audio/mp4';
          } else if (MediaRecorder.isTypeSupported('audio/ogg')) {
            mimeType = 'audio/ogg';
          }
        }

        const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) {
            audioChunksRef.current.push(event.data);
          }
        };

        recorder.start(250); // Record in 250ms chunks
        setSeconds(0);
        setDone(false);
        setTranscript('');
        setRecording(true);
      } catch (err: any) {
        if(session.current!==token)return;
        release();setPending(false);
        if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
          setErrorMessage('Microphone access denied. Please enable microphone permissions in your browser.');
        } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
          setErrorMessage('No microphone device detected on this system.');
        } else {
          setErrorMessage(err.message || 'Could not start microphone recording.');
        }
      }
    } else {
      // Stop recording and dispatch audio to Whisper
      setRecording(false);
      setTranscribing(true);

      const recorder = mediaRecorderRef.current;
      if (!recorder || recorder.state === 'inactive') {
        setTranscribing(false);
        return;
      }

      recorder.onstop = async () => {
        // Release microphone device
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
        }

        const mimeType = recorder.mimeType || 'audio/webm';
        const ext = mimeType.includes('mp4') ? 'mp4' : mimeType.includes('ogg') ? 'ogg' : 'webm';
        const audioBlob = new Blob(audioChunksRef.current, { type: mimeType });

        try {
          const res = await api.uploadVoiceMemo(audioBlob, `memo_${Date.now()}.${ext}`);
          if(session.current!==token)return;
          const finalTranscript = res.transcript?.trim();
          if (!finalTranscript) throw new Error('No transcript was returned. Check the speech model and try again.');
          setTranscript(finalTranscript);
          setDone(true);
          try {await onMemoRecorded('Voice Memo',seconds,finalTranscript,res.task_id)}
          catch {if(session.current===token)setErrorMessage('Transcript saved in Calls. Could not create the follow-up task.')}
        } catch (uploadErr: any) {
          if(session.current!==token)return;
          setErrorMessage(uploadErr.message || 'Whisper transcription failed. Please try again.');
        } finally {
          if(session.current===token)setTranscribing(false);
        }
      };

      try {
        recorder.stop();
      } catch (stopErr: any) {
        release();setErrorMessage('Recording stopped. Please try again.');
        setTranscribing(false);
      }
    }
  };

  const fmt = (sec: number) => {
    const m = Math.floor(sec / 60).toString().padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-fade-in">
      {/* Scrim */}
      <div className="fixed inset-0 modal-scrim" onClick={onClose} />

      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Voice memo" className="memo-console relative w-full max-w-md">
        <header>
          <h2>Voice memo</h2>
          <button aria-label="Close voice memo" onClick={onClose}><X size={18}/></button>
        </header>
        <div className="memo-body">
          <div className="memo-readout" data-live={recording}>
            <time>{fmt(seconds)}</time>
            <div key={String(recording)} ref={meter} aria-hidden="true" className="sound-print memo-level">
              {Array.from({length:48},(_,i)=><i key={i}/>)}
            </div>
            <div className="meter-scale" aria-hidden="true">
              {Array.from({length:49},(_,i)=><i key={i}/>)}
            </div>
          </div>
          <p role="status">{pending?'Waiting for microphone permission…':transcribing?'Transcribing…':recording?'Recording from microphone':done?'Transcript ready':'Ready to record'}</p>
          {errorMessage && <p role="alert">{errorMessage}</p>}
          <button className="record-control" onClick={handleStartStop} disabled={transcribing||pending} data-live={recording}
            title={recording?'Tap to finish recording':done?'Tap to record another memo':'Tap to start recording'}>
            {transcribing||pending?<Spinner size="sm"/>:recording?<Square size={14} fill="currentColor"/>:<Mic size={18}/>}
            {pending?'Connecting…':transcribing?'Transcribing…':recording?'Stop and transcribe':done?'Record another memo':'Start recording'}
          </button>
          {done && transcript && <blockquote>{transcript}</blockquote>}
        </div>
        <footer><Shield size={14}/> {recording?'Closing discards this recording':'Speech is transcribed on this device.'}</footer>
      </div>
    </div>
  );
};
