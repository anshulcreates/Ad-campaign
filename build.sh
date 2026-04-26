#!/bin/bash
set -e
echo "const GROQ_API_KEY = '${GROQ_API_KEY}';" > js/config.js
echo "Build complete — config.js generated from environment."
