#!/bin/bash
# Assemble le film « une année à la ferme » à partir des images d'annee.mjs :
# une image tous les deux jours, fondue dans la suivante, 30 images par seconde.
#   bash montage-annee.sh <dossier d'images> <dossier de sortie>
# Écrit annee-a-la-ferme.mp4 (paysage), -portrait.mp4 (téléphone) et leurs affiches .webp, au même cadre.
# Une image clé par seconde : la règle des mois déplace la lecture au doigt.
# 1600 × 900 en qualité 30 : trois fois plus léger qu'en 1920, sans différence visible.
set -eu
SRC=$1; OUT=$2; FILS=${FILS:-2}; AFFICHE=${AFFICHE:-j194.jpg}
mkdir -p "$OUT"
[ "$(ls "$SRC"/j*.jpg | wc -l)" -eq 183 ] || { echo "il manque des images"; exit 1; }
L=$(mktemp); trap 'rm -f "$L"' EXIT
# La première image revient à la fin : le dernier jour se fond dans le premier et la boucle ne saute pas.
{ for f in "$SRC"/j*.jpg "$SRC"/j000.jpg; do printf "file '%s'\nduration 0.0666666\n" "$(realpath "$f")"; done; } > "$L"
monter() { # filtre, sortie, qualité
  nice -n 12 ffmpeg -v error -y -threads "$FILS" -f concat -safe 0 -r 15 -i "$L" \
    -vf "framerate=fps=30:interp_start=0:interp_end=255:scene=100,$1,format=yuv420p" -frames:v 366 \
    -an -c:v libx264 -preset slow -profile:v high -crf "$3" -g 30 -x264-params "threads=$FILS" -color_primaries bt709 -color_trc bt709 -colorspace bt709 \
    -movflags +faststart "$2"
}
monter "scale=1600:900" "$OUT/annee-a-la-ferme.mp4" "${CRF:-30}"
PORTRAIT="crop=768:960:640:120" # la serre et les planches, le bout du tunnel à gauche
monter "$PORTRAIT,scale=640:800" "$OUT/annee-a-la-ferme-portrait.mp4" "${CRF:-30}"
ffmpeg -v error -y -i "$SRC/$AFFICHE" -c:v libwebp -quality 84 -compression_level 6 "$OUT/annee-a-la-ferme.webp"
ffmpeg -v error -y -i "$SRC/$AFFICHE" -vf "$PORTRAIT" -c:v libwebp -quality 82 -compression_level 6 "$OUT/annee-a-la-ferme-portrait.webp"
for f in "$OUT"/annee-a-la-ferme*; do echo "$(basename "$f") $(stat -c %s "$f") octets $(ffprobe -v error -show_entries stream=width,height,nb_frames,duration -of csv=p=0 "$f" | head -1)"; done
