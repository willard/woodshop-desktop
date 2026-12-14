# Textures

| File | What it is | Source | Licence |
| --- | --- | --- | --- |
| `face-grain.jpg` | The face grain every bare or stained part is drawn with (Phase 8.8) | [ambientCG Wood048](https://ambientcg.com/a/Wood048), `Wood048_1K-JPG_Color.jpg` | [CC0 1.0](https://docs.ambientcg.com/license/) |

`face-grain.jpg` is the colour map made grey, shrunk to 512 px and lifted so its darkest grain is
76% white: the wood's tone comes from the material, and the photo only adds its figure. Remade
with ImageMagick:

```bash
magick Wood048_1K-JPG_Color.jpg -colorspace Gray -resize 512x512 -auto-level +level 76%,100% -strip -quality 78 face-grain.jpg
```

It is inlined into the app and the 3D plan (`?inline`), so keep it small. Add only textures with
a licence that allows any use without credit (CC0), never one taken from another site.
