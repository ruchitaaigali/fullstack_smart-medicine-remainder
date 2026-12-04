import { useCallback, useEffect, useRef, useState } from 'react'

const toneFiles = {
  'soft-chime': 'soft-chime.wav',
  'warm-bell': 'warm-bell.wav',
  'calm-pulse': 'calm-pulse.wav',
}

function useReminderAudio(preferences, shouldPlay, activeKey) {
  const audioRef = useRef(null)
  const audioToneRef = useRef('')
  const repeatingRef = useRef(false)
  const [error, setError] = useState('')

  const getAudio = useCallback(() => {
    if (typeof window.Audio !== 'function') {
      throw new Error('Audio playback is not supported by this browser.')
    }

    const tone = toneFiles[preferences.tone] ? preferences.tone : 'soft-chime'
    if (!audioRef.current || audioToneRef.current !== tone) {
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current.removeAttribute('src')
        audioRef.current.load()
      }

      const audio = new window.Audio(`/sounds/${toneFiles[tone]}`)
      audioRef.current = audio
      audio.preload = 'auto'
      audioToneRef.current = tone
      audio.addEventListener('ended', () => {
        if (!repeatingRef.current || audioRef.current !== audio) return
        audio.currentTime = 0
        audio.play().catch((playbackError) => {
          repeatingRef.current = false
          setError(`Alarm playback failed: ${playbackError.message}`)
        })
      })
      audio.addEventListener('error', () => {
        if (audioRef.current !== audio) return
        repeatingRef.current = false
        setError('The local alarm sound could not be loaded. Check the frontend sound assets.')
      })
    }

    audioRef.current.volume = Math.min(1, Math.max(0, preferences.volume))
    return audioRef.current
  }, [preferences.tone, preferences.volume])

  const stopNow = useCallback(() => {
    repeatingRef.current = false
    const audio = audioRef.current
    if (!audio) return
    audio.pause()
    audio.currentTime = 0
  }, [])

  const playPreview = useCallback(async () => {
    setError('')
    try {
      const audio = getAudio()
      repeatingRef.current = shouldPlay && preferences.soundEnabled
      audio.currentTime = 0
      await audio.play()
    } catch (playbackError) {
      repeatingRef.current = false
      const message = `Alarm playback failed: ${playbackError.message}`
      setError(message)
      throw new Error(message)
    }
  }, [getAudio, preferences.soundEnabled, shouldPlay])

  useEffect(() => {
    if (!shouldPlay || !preferences.soundEnabled) {
      if (repeatingRef.current) stopNow()
      return undefined
    }

    let active = true
    let audio
    try {
      audio = getAudio()
      repeatingRef.current = true
      audio.currentTime = 0
      audio.play()
        .then(() => setError(''))
        .catch((playbackError) => {
          repeatingRef.current = false
          if (active) setError(`Alarm playback failed: ${playbackError.message}`)
        })
    } catch (playbackError) {
      repeatingRef.current = false
      const message = `Alarm playback failed: ${playbackError.message}`
      Promise.resolve().then(() => {
        if (active) setError(message)
      })
    }

    return () => {
      active = false
      if (repeatingRef.current) stopNow()
      else if (audio) {
        audio.pause()
        audio.currentTime = 0
      }
    }
  }, [activeKey, getAudio, preferences.soundEnabled, shouldPlay, stopNow])

  useEffect(() => () => {
    stopNow()
    if (audioRef.current) {
      audioRef.current.removeAttribute('src')
      audioRef.current.load()
      audioRef.current = null
    }
  }, [stopNow])

  return { error, playPreview, stopNow }
}

export default useReminderAudio
