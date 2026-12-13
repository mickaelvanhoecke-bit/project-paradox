#!/bin/zsh
cd "$(dirname "$0")"
if [ -f "correctif.css" ]; then
  cat correctif.css >> css/style.css
  rm correctif.css
fi
if [ -f "correctif.sh" ]; then
  chmod +x correctif.sh
  ./correctif.sh
  rm correctif.sh
fi
netlify deploy --prod --dir=.
