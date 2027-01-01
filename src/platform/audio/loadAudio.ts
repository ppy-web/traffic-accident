/** 仅在音频解锁后读取同源素材，版本参数让旧 PWA 缓存中的重制音效失效。 */
export async function loadAudio(ctx: AudioContext, name: string): Promise<AudioBuffer> {
  const version = name === 'redline' ? '?v=3457513074' : ['capture', 'cheer', 'frog'].includes(name) ? '?v=2' : '';
  const response = await fetch(`./assets/audio/${name}.mp3${version}`);
  if (response.ok === false) throw new Error(`Audio ${name}: ${response.status}`);
  return ctx.decodeAudioData(await response.arrayBuffer());
}
