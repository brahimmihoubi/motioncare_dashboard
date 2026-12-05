import React, { useState, useEffect } from 'react';
import { ExoskeletonService, DataService } from '../services/api';
import { ExoSessionLiveState, ExoTelemetry, ExoDeviceStatus } from '../types';
import { io, Socket } from 'socket.io-client';
import { Play, Pause, Square, AlertOctagon, RotateCcw, Cpu, Activity, Battery, AlertTriangle } from 'lucide-react';

interface LiveSessionViewProps {
  sessionId: number;
  onBack: () => void;
}

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || 'http://localhost:5000';
const SUPPORTED_PROFILES = ['LEG_CURL', 'KNEE_FLEX_EXT'];

const ERROR_MESSAGES: Record<string, string> = {
  NO_EXERCISE: 'Select an exercise first',
  UNSUPPORTED_PROFILE: 'This exercise is not available on the prototype yet',
  RANGE_TOO_SMALL: 'Exercise range is too small — check the exercise settings',
  BUSY: 'Stop the current exercise before changing it',
  PCA9685_NOT_FOUND: 'Device hardware error (servo driver)',
  CONNECTION_LOST: 'Connection was lost — the exercise was paused. Press Resume',
  EMERGENCY_STOP: 'Emergency stop — the knee is holding its position',
};

export default function LiveSessionView({ sessionId, onBack }: LiveSessionViewProps) {
  const [exoState, setExoState] = useState<ExoSessionLiveState | null>(null);
  const [telemetry, setTelemetry] = useState<ExoTelemetry>({});
  const [deviceOnline, setDeviceOnline] = useState<boolean>(false);
  const [exercises, setExercises] = useState<any[]>([]);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchState = async () => {
      try {
        const res = await ExoskeletonService.getState(sessionId);
        const data: ExoSessionLiveState = res.data;
        setExoState(data);
        if (data?.telemetry) setTelemetry(data.telemetry);
        if (Array.isArray(data?.devices)) {
          setDeviceOnline(data.devices.some((d) => d.online));
        }
      } catch (e: any) {
        if (e.response && e.response.status === 404) {
          try {
            await ExoskeletonService.initSession(sessionId, 300);
            const res2 = await ExoskeletonService.getState(sessionId);
            setExoState(res2.data);
          } catch {
            setError('Failed to initialize exoskeleton session.');
          }
        } else {
          setError('Failed to fetch exoskeleton state.');
        }
      } finally {
        setLoading(false);
      }
    };

    const fetchExercises = async () => {
      try {
        const res = await DataService.getExercises();
        setExercises(res?.data || []);
      } catch {
        // Non-fatal
      }
    };

    fetchState();
    fetchExercises();

    const newSocket = io(SOCKET_URL);
    setSocket(newSocket);

    newSocket.on('connect', () => {
      newSocket.emit('join_session', sessionId);
    });

    newSocket.on('exo:state_update', (data: ExoSessionLiveState) => {
      if (data.session_id === sessionId) {
        setExoState((prev) => ({ ...prev, ...data }));
      }
    });

    newSocket.on('exo:update', (data: ExoTelemetry) => {
      if (!data.session_id || data.session_id === sessionId) {
        setTelemetry(data);
      }
    });

    newSocket.on('exo:device_status', (data: ExoDeviceStatus) => {
      setDeviceOnline(Boolean(data?.online));
    });

    return () => {
      newSocket.emit('leave_session', sessionId);
      newSocket.disconnect();
    };
  }, [sessionId]);

  const handleAction = async (action: 'start' | 'pause' | 'resume' | 'stop' | 'emergencyStop') => {
    try {
      if (action === 'start') await ExoskeletonService.start(sessionId);
      if (action === 'pause') await ExoskeletonService.pause(sessionId);
      if (action === 'resume') await ExoskeletonService.resume(sessionId);
      if (action === 'stop') await ExoskeletonService.stop(sessionId);
      if (action === 'emergencyStop') await ExoskeletonService.emergencyStop(sessionId);
    } catch (e: any) {
      alert(`Action failed: ${e.response?.data?.message || e.message}`);
    }
  };

  const handleSelectExercise = async (exerciseId: number) => {
    try {
      await ExoskeletonService.setExercise(sessionId, exerciseId);
      setExoState((prev) => (prev ? { ...prev, current_exercise_id: exerciseId } : prev));
    } catch (e: any) {
      alert(`Failed to select exercise: ${e.response?.data?.message || e.message}`);
    }
  };

  if (loading) return <div className="p-8">Connecting to hardware...</div>;
  if (error) return <div className="p-8 text-red-500">{error}</div>;
  if (!exoState) return <div className="p-8">State unavailable.</div>;

  const selectedEx = exercises.find((ex) => ex.id === exoState.current_exercise_id);
  const servo1Val = telemetry.servo1Angle ?? 0;
  const activeProfile = telemetry.profileCode || selectedEx?.profile_code;
  const hipText = servo1Val === 0 && SUPPORTED_PROFILES.includes(activeProfile) ? 'OFF' : `${servo1Val}°`;
  const batteryPct = telemetry.batteryLevel ?? 0;
  const errorMessage = telemetry.errorCode ? (ERROR_MESSAGES[telemetry.errorCode] || telemetry.errorCode) : null;

  return (
    <div className="p-8 max-w-4xl mx-auto animate-in fade-in duration-500">
      <div className="flex items-center justify-between gap-4 mb-8">
        <div className="flex items-center gap-4">
          <button onClick={onBack} className="text-slate-500 hover:text-slate-800 dark:hover:text-white transition-colors">
            ← Back to Sessions
          </button>
          <h1 className="text-3xl font-bold text-slate-800 dark:text-white">Live Session Control</h1>
        </div>
        <div
          className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-bold ${
            deviceOnline
              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
              : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-300'
          }`}
        >
          <Cpu className="w-4 h-4" />
          {deviceOnline ? 'ESP32 Online' : 'ESP32 Offline'}
        </div>
      </div>

      {/* State & Timer Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 flex flex-col items-center justify-center relative overflow-hidden">
          {exoState.state === 'emergency_stop' && (
            <div className="absolute inset-0 bg-red-500/10 animate-pulse border-2 border-red-500 rounded-2xl pointer-events-none" />
          )}

          <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wider mb-4">System State</h2>

          <div
            className="text-5xl font-black mb-2 capitalize"
            style={{
              color:
                exoState.state === 'running'
                  ? '#10b981'
                  : exoState.state === 'emergency_stop'
                    ? '#ef4444'
                    : exoState.state === 'paused'
                      ? '#f59e0b'
                      : '#3b82f6',
            }}
          >
            {exoState.state}
          </div>

          <div className="text-slate-500 font-medium">Motor: {exoState.motor_state}</div>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 flex flex-col items-center justify-center">
          <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wider mb-4">
            {exoState.state === 'countdown' ? 'Starting In' : 'Elapsed Time'}
          </h2>

          {exoState.state === 'countdown' ? (
            <div className="text-7xl font-black text-amber-500">{exoState.countdown_remaining}</div>
          ) : (
            <div className="text-7xl font-black text-slate-800 dark:text-white font-mono">
              {Math.floor((exoState.elapsed_seconds || 0) / 60).toString().padStart(2, '0')}:
              {((exoState.elapsed_seconds || 0) % 60).toString().padStart(2, '0')}
            </div>
          )}
        </div>
      </div>

      {/* Live ESP32 Hardware Telemetry */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 mb-1">
            <Activity className="w-4 h-4 text-cyan-500" />
            Knee Angle
          </div>
          <div className="text-2xl font-bold text-slate-800 dark:text-white">
            {telemetry.servo2Angle ?? telemetry.jointAngle ?? 0}°
          </div>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 mb-1">
            <Activity className="w-4 h-4 text-emerald-500" />
            Hip
          </div>
          <div className={`text-2xl font-bold ${hipText === 'OFF' ? 'text-slate-400' : 'text-slate-800 dark:text-white'}`}>
            {hipText}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 mb-1">
            <Play className="w-4 h-4 text-amber-500" />
            Progress
          </div>
          <div className="text-lg font-bold text-slate-800 dark:text-white">
            Rep {telemetry.repCount ?? 0} · Set {telemetry.setCount ?? 0}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 mb-1">
            <Battery className={`w-4 h-4 ${batteryPct < 20 ? 'text-red-500' : 'text-emerald-500'}`} />
            Battery
          </div>
          <div className={`text-2xl font-bold ${batteryPct < 20 ? 'text-red-500' : 'text-slate-800 dark:text-white'}`}>
            {batteryPct}%
          </div>
        </div>
      </div>

      {/* Pre-Programmed Exercise Selector */}
      {exercises.length > 0 && (
        <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-6 mb-6">
          <h2 className="text-sm font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wider mb-3">
            Pre-Programmed Exercise
          </h2>
          <div className="flex flex-wrap gap-2">
            {exercises.map((ex) => {
              const supported = SUPPORTED_PROFILES.includes(ex.profile_code);
              const selected = exoState.current_exercise_id === ex.id;
              return (
                <button
                  key={ex.id}
                  disabled={!supported}
                  onClick={() => supported && handleSelectExercise(ex.id)}
                  className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all border ${
                    !supported
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700 opacity-50 cursor-not-allowed'
                      : selected
                        ? 'bg-cyan-500 text-white border-cyan-500 shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-700/50 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {ex.name}{!supported ? ' (Not on prototype)' : ''}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Error Banner */}
      {errorMessage && (
        <div className="flex items-center gap-3 bg-red-500/10 border border-red-500/40 text-red-600 dark:text-red-400 rounded-2xl p-4 mb-6 font-semibold text-sm">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Controls */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 p-8">
        <h2 className="text-lg font-bold text-slate-800 dark:text-white mb-6">Exoskeleton Controls</h2>

        <div className="flex flex-wrap gap-4 justify-center">
          {(exoState.state === 'pending' || exoState.state === 'stopped' || exoState.state === 'completed') && (
            <button
              onClick={() => handleAction('start')}
              className="flex items-center gap-2 px-8 py-4 bg-emerald-500 hover:bg-emerald-600 text-white font-bold rounded-2xl transition-all shadow-lg shadow-emerald-500/30 hover:scale-105 active:scale-95"
            >
              <Play className="w-6 h-6 fill-current" />
              {exoState.state === 'pending' ? 'START' : 'RESTART'}
            </button>
          )}

          {exoState.state === 'running' && (
            <button
              onClick={() => handleAction('pause')}
              className="flex items-center gap-2 px-8 py-4 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-2xl transition-all shadow-lg shadow-amber-500/30 hover:scale-105 active:scale-95"
            >
              <Pause className="w-6 h-6 fill-current" />
              PAUSE
            </button>
          )}

          {exoState.state === 'paused' && (
            <button
              onClick={() => handleAction('resume')}
              className="flex items-center gap-2 px-8 py-4 bg-emerald-500 hover:bg-emerald-600 text-white font-bold rounded-2xl transition-all shadow-lg shadow-emerald-500/30 hover:scale-105 active:scale-95"
            >
              <RotateCcw className="w-6 h-6" />
              RESUME
            </button>
          )}

          {(exoState.state === 'running' || exoState.state === 'paused' || exoState.state === 'countdown') && (
            <button
              onClick={() => handleAction('stop')}
              className="flex items-center gap-2 px-8 py-4 bg-slate-500 hover:bg-slate-600 text-white font-bold rounded-2xl transition-all shadow-lg shadow-slate-500/30 hover:scale-105 active:scale-95"
            >
              <Square className="w-6 h-6 fill-current" />
              STOP
            </button>
          )}

          <div className="w-full h-px bg-slate-200 dark:bg-slate-700 my-4" />

          {exoState.state !== 'emergency_stop' && exoState.state !== 'completed' && (
            <button
              onClick={() => handleAction('emergencyStop')}
              className="flex items-center gap-2 px-12 py-4 bg-red-600 hover:bg-red-700 text-white font-black text-xl rounded-2xl transition-all shadow-xl shadow-red-600/40 hover:scale-105 active:scale-95 w-full justify-center"
            >
              <AlertOctagon className="w-8 h-8" />
              EMERGENCY STOP
            </button>
          )}

          {exoState.state === 'emergency_stop' && (
            <button
              onClick={() => handleAction('start')}
              className="flex items-center gap-2 px-8 py-4 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-2xl transition-all shadow-lg shadow-blue-600/30 hover:scale-105 active:scale-95 w-full justify-center"
            >
              <RotateCcw className="w-6 h-6" />
              RESTART SYSTEM
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
