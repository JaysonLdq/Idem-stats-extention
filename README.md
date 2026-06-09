# idem-stats-extension — Chrome MV3

Lit le score de **Basket Random** (CrazyGames) et le renvoie à l'API idem-stats.

## Pourquoi cette approche
Le jeu tourne dans un `<canvas>` à l'intérieur d'une iframe cross-origin. On ne peut donc
**pas lire le DOM ni le canvas**. On utilise `chrome.tabs.captureVisibleTab` pour capturer
l'onglet, on recadre deux zones (calibrées par l'utilisateur) et on classe chaque chiffre par
**template matching** (6 modèles par couleur : 0..5).

> ⚠️ Capturer/automatiser un jeu hébergé peut enfreindre les CGU de CrazyGames.
> Usage **strictement personnel**.

## Charger en dev
1. Build : aucun (extension JS pure).
2. Chrome → `chrome://extensions` → Activer le mode développeur → "Charger l'extension non
   empaquetée" → sélectionner ce dossier.
3. Ouvre `crazygames.com/game/basket-random`, clique sur l'icône, connecte-toi,
   sélectionne un match (ou colle un code), calibre les 2 zones de score, démarre la détection.

## Configuration
URL API dans le popup (par défaut `http://localhost:3000`). Stockée en `chrome.storage.local`.
