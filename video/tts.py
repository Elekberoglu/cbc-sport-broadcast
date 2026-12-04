import asyncio, json, os, edge_tts
cfg = json.load(open('video/narration.json', encoding='utf-8'))
os.makedirs('video/audio', exist_ok=True)
async def main():
    for v in cfg['voices']:
        for sid, text in cfg['segments'].items():
            out = f'video/audio/{v}_{sid}.mp3'
            await edge_tts.Communicate(text, v, rate=cfg.get('rate', '+0%')).save(out)
            print('ok', out, os.path.getsize(out))
asyncio.run(main())
