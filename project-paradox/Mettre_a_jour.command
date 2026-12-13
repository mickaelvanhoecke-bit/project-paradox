#!/bin/zsh
cd "$(dirname "$0")"
netlify deploy --prod --dir=.
