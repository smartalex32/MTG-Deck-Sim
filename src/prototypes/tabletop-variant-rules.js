// Shared table variant rules for Commander FFA, Giant teams, and Pinnacle (Seam E).
// Pure, DOM-free classic script (no ESM syntax) so the static tabletop page,
// TypeScript workspace model, and Node test suite share one authoritative implementation.
(() => {
  'use strict';

  const TEAM_NAMES = Object.freeze(['Sun', 'Moon']);

  const PRESETS = Object.freeze({
    ffa: Object.freeze({
      id: 'ffa',
      label: 'Commander FFA',
      summary: 'Commander · 2–6 seats FFA',
      minSeats: 2,
      maxSeats: 6,
      defaultSeats: 4,
      fixedSeats: false,
      life: 40,
      poison: 10,
      commanderDamage: 21,
      per: 'player',
      teamCount: 0,
      teamSize: 0,
      tabletopPresetId: 'commander',
      aliases: Object.freeze(['commander', 'six']),
    }),
    '2hg': Object.freeze({
      id: '2hg',
      label: '2HG Commander',
      summary: '2HG · 4 seats · 2 teams of 2',
      minSeats: 4,
      maxSeats: 4,
      defaultSeats: 4,
      fixedSeats: true,
      life: 60,
      poison: 15,
      commanderDamage: 21,
      per: 'team',
      teamCount: 2,
      teamSize: 2,
      tabletopPresetId: 'two',
      aliases: Object.freeze(['two']),
    }),
    '3hg': Object.freeze({
      id: '3hg',
      label: '3HG Commander',
      summary: '3HG · 6 seats · 2 teams of 3',
      minSeats: 6,
      maxSeats: 6,
      defaultSeats: 6,
      fixedSeats: true,
      life: 60,
      poison: 20,
      commanderDamage: 21,
      per: 'team',
      teamCount: 2,
      teamSize: 3,
      tabletopPresetId: 'three',
      aliases: Object.freeze(['three']),
    }),
    pin: Object.freeze({
      id: 'pin',
      label: 'Pinnacle',
      summary: 'Pinnacle · 5 fixed seats',
      minSeats: 5,
      maxSeats: 5,
      defaultSeats: 5,
      fixedSeats: true,
      life: 40,
      poison: 10,
      commanderDamage: 21,
      per: 'player',
      teamCount: 0,
      teamSize: 0,
      tabletopPresetId: 'pinnacle',
      aliases: Object.freeze(['pinnacle']),
    }),
  });

  const PRESET_ORDER = Object.freeze(['ffa', '2hg', '3hg', 'pin']);

  const PRESET_ALIAS_MAP = Object.freeze({
    ffa: 'ffa',
    commander: 'ffa',
    six: 'ffa',
    '2hg': '2hg',
    two: '2hg',
    '3hg': '3hg',
    three: '3hg',
    pin: 'pin',
    pinnacle: 'pin',
  });

  const DELEGATABLE_CAPABILITIES = Object.freeze([
    'untap_draw',
    'pass_priority',
    'declare_attackers',
    'declare_blockers',
    'tap_permanents',
    'manage_counters',
    'resolve_stack',
  ]);

  const DELEGATABLE_CAPABILITY_SET = new Set(DELEGATABLE_CAPABILITIES);

  const TABLETOP_MODES = Object.freeze([
    Object.freeze({ id: 'board', label: 'Personal Board', variantOnly: null }),
    Object.freeze({ id: 'team', label: 'Team Battlefield', variantOnly: 'giant' }),
    Object.freeze({ id: 'pin', label: 'Pinnacle Ring', variantOnly: 'pin' }),
    Object.freeze({ id: 'stack', label: 'Stack', variantOnly: null }),
    Object.freeze({ id: 'tutor', label: 'Private Tutor', variantOnly: null }),
    Object.freeze({ id: 'fan', label: 'Graveyard / Exile', variantOnly: null }),
    Object.freeze({ id: 'cmd', label: 'Commander Damage', variantOnly: null }),
    Object.freeze({ id: 'elim', label: 'Elimination & Permissions', variantOnly: null }),
  ]);

  const DEPTH_LEVELS = Object.freeze([1, 2, 3]);

  function normalizePresetId(id) {
    if (typeof id !== 'string') return 'ffa';
    const key = id.trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(PRESET_ALIAS_MAP, key)
      ? PRESET_ALIAS_MAP[key]
      : 'ffa';
  }

  function getPreset(id) {
    return PRESETS[normalizePresetId(id)];
  }

  function validateFfaSeats(seats) {
    if (seats === null || seats === undefined || seats === '' || typeof seats === 'boolean') {
      return 4;
    }
    const n = Number(seats);
    if (!Number.isInteger(n) || n < 2 || n > 6) {
      return 4;
    }
    return n;
  }

  function getTeamCount(presetId) {
    return getPreset(presetId).teamCount;
  }

  function getTeamIndex(presetId, seatIndex) {
    if (!Number.isInteger(seatIndex) || seatIndex < 0) return -1;
    const preset = getPreset(presetId);
    if (preset.id === '2hg') {
      if (seatIndex >= 4) return -1;
      return seatIndex < 2 ? 0 : 1;
    }
    if (preset.id === '3hg') {
      if (seatIndex >= 6) return -1;
      return seatIndex < 3 ? 0 : 1;
    }
    return -1;
  }

  function getTeamName(teamIndex) {
    return Number.isInteger(teamIndex) && teamIndex >= 0 && teamIndex < TEAM_NAMES.length
      ? TEAM_NAMES[teamIndex]
      : null;
  }

  function getPinnacleRelationships(originalSeatIds, focusSeatId) {
    if (!Array.isArray(originalSeatIds) || originalSeatIds.length !== 5) {
      return Object.freeze({
        seatId: focusSeatId,
        neighbors: Object.freeze([]),
        opponents: Object.freeze([]),
      });
    }
    const index = originalSeatIds.indexOf(focusSeatId);
    if (index === -1) {
      return Object.freeze({
        seatId: focusSeatId,
        neighbors: Object.freeze([]),
        opponents: Object.freeze([]),
      });
    }
    const neighbors = Object.freeze([
      originalSeatIds[(index + 4) % 5],
      originalSeatIds[(index + 1) % 5],
    ]);
    const opponents = Object.freeze([
      originalSeatIds[(index + 2) % 5],
      originalSeatIds[(index + 3) % 5],
    ]);
    return Object.freeze({
      seatId: focusSeatId,
      neighbors,
      opponents,
    });
  }

  function normalizeSeatStateMap(seatStates) {
    const map = Object.create(null);
    if (Array.isArray(seatStates)) {
      for (const item of seatStates) {
        if (item && typeof item.id === 'string') {
          map[item.id] = item;
        }
      }
      return map;
    }
    if (seatStates && typeof seatStates === 'object') {
      for (const key of Object.keys(seatStates)) {
        map[key] = seatStates[key];
      }
    }
    return map;
  }

  function isSeatEliminated(state) {
    if (!state || typeof state !== 'object') return false;
    if (typeof state.eliminated === 'boolean') return state.eliminated;
    if (typeof state.status === 'string') {
      const normalized = state.status.trim().toLowerCase();
      return normalized === 'eliminated' || normalized === 'spectator' || normalized === 'out';
    }
    return false;
  }

  function evaluatePinnacleOutcome(originalSeatIds, seatStates) {
    if (!Array.isArray(originalSeatIds) || originalSeatIds.length !== 5) {
      return Object.freeze({
        winners: Object.freeze([]),
        outcome: 'none',
        perSeat: Object.freeze({}),
      });
    }
    const stateMap = normalizeSeatStateMap(seatStates);
    const perSeat = {};
    const winners = [];

    for (const seatId of originalSeatIds) {
      const rel = getPinnacleRelationships(originalSeatIds, seatId);
      const eliminated = isSeatEliminated(stateMap[seatId]);
      const eliminatedOpponents = rel.opponents.filter((oppId) => isSeatEliminated(stateMap[oppId]));
      const qualifies = !eliminated && rel.opponents.length === 2 && eliminatedOpponents.length === 2;
      if (qualifies) {
        winners.push(seatId);
      }
      perSeat[seatId] = Object.freeze({
        seatId,
        eliminated,
        neighbors: rel.neighbors,
        opponents: rel.opponents,
        eliminatedOpponents: Object.freeze(eliminatedOpponents),
        eliminatedOpponentCount: eliminatedOpponents.length,
        qualifies,
      });
    }

    const outcome = winners.length === 0 ? 'none' : winners.length === 1 ? 'win' : 'draw';

    return Object.freeze({
      winners: Object.freeze(winners),
      outcome,
      perSeat: Object.freeze(perSeat),
    });
  }

  function getDamageSeverity(amount, threshold) {
    if (
      typeof amount !== 'number' ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      typeof threshold !== 'number' ||
      !Number.isFinite(threshold) ||
      threshold <= 0
    ) {
      return 'normal';
    }
    if (amount >= threshold) return 'threshold';
    if (amount * 10 >= threshold * 7) return 'warning';
    return 'normal';
  }

  function evaluateThresholdNotices(presetId, targets, overrides) {
    const preset = getPreset(presetId);
    const poisonThreshold =
      overrides && typeof overrides.poison === 'number' && overrides.poison > 0
        ? overrides.poison
        : preset.poison;
    const commanderThreshold =
      overrides && typeof overrides.commanderDamage === 'number' && overrides.commanderDamage > 0
        ? overrides.commanderDamage
        : preset.commanderDamage;
    const scope = preset.per;
    const notices = [];

    if (!Array.isArray(targets)) {
      return Object.freeze(notices);
    }

    for (const target of targets) {
      if (!target || typeof target.id !== 'string') continue;
      const targetLabel = target.label || target.id;

      if (typeof target.poison === 'number') {
        const severity = getDamageSeverity(target.poison, poisonThreshold);
        if (severity !== 'normal') {
          notices.push(
            Object.freeze({
              kind: 'poison',
              scope,
              targetId: target.id,
              targetLabel,
              commanderId: null,
              commanderName: null,
              amount: target.poison,
              threshold: poisonThreshold,
              severity,
              tone: severity === 'threshold' ? 'rose' : 'lumen',
              autoEliminate: false,
              message:
                severity === 'threshold'
                  ? `${targetLabel} reached ${target.poison}/${poisonThreshold} poison (${scope}). Confirm manually; DeckLab never eliminates a player automatically.`
                  : `${targetLabel} is at ${target.poison}/${poisonThreshold} poison (${scope}).`,
            })
          );
        }
      }

      if (target.commanderDamage && typeof target.commanderDamage === 'object') {
        for (const commanderId of Object.keys(target.commanderDamage)) {
          const raw = target.commanderDamage[commanderId];
          const amount = typeof raw === 'number' ? raw : raw && typeof raw.damage === 'number' ? raw.damage : 0;
          const commanderName =
            raw && typeof raw === 'object' && typeof raw.name === 'string' && raw.name
              ? raw.name
              : commanderId;
          const severity = getDamageSeverity(amount, commanderThreshold);
          if (severity !== 'normal') {
            notices.push(
              Object.freeze({
                kind: 'commanderDamage',
                scope,
                targetId: target.id,
                targetLabel,
                commanderId,
                commanderName,
                amount,
                threshold: commanderThreshold,
                severity,
                tone: severity === 'threshold' ? 'rose' : 'lumen',
                autoEliminate: false,
                message:
                  severity === 'threshold'
                    ? `${targetLabel} reached ${amount}/${commanderThreshold} commander damage from ${commanderName} (${scope}). Confirm manually; DeckLab never eliminates a player automatically.`
                    : `${targetLabel} is at ${amount}/${commanderThreshold} commander damage from ${commanderName} (${scope}).`,
              })
            );
          }
        }
      }
    }

    return Object.freeze(notices);
  }

  function selectEliminationCleanupCards(cards, ownerId) {
    if (!Array.isArray(cards) || typeof ownerId !== 'string') {
      return Object.freeze([]);
    }
    const selected = [];
    for (const card of cards) {
      if (!card || card.owner !== ownerId) continue;
      const cardId = typeof card.cardId === 'string' ? card.cardId : card.id;
      const zone = typeof card.zone === 'string' ? card.zone : 'unknown';
      const controller = typeof card.controller === 'string' ? card.controller : card.owner;
      const isPubliclyRevealed =
        card.revealed === true || (Array.isArray(card.revealed) && card.revealed.includes('all'));
      const isHiddenZone = zone === 'hand' || zone === 'library';
      const isFaceDown = Boolean(card.down || card.faceDown || card.hidden);
      const concealed = isFaceDown || (isHiddenZone && !isPubliclyRevealed);

      if (concealed) {
        selected.push(
          Object.freeze({
            cardId,
            zone,
            owner: card.owner,
            controller,
            concealed: true,
            label: 'Hidden card',
          })
        );
      } else {
        selected.push(
          Object.freeze({
            cardId,
            zone,
            owner: card.owner,
            controller,
            concealed: false,
            label:
              typeof card.name === 'string' && card.name
                ? card.name
                : typeof card.label === 'string' && card.label
                  ? card.label
                  : String(cardId),
          })
        );
      }
    }
    return Object.freeze(selected);
  }

  function isDelegationCapabilityAllowed(capability) {
    if (typeof capability !== 'string') return false;
    const normalized = capability.trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (
      normalized === 'view_hand' ||
      normalized === 'view_my_hand' ||
      normalized === 'view_library' ||
      normalized === 'peek_hand' ||
      normalized === 'see_hand'
    ) {
      return false;
    }
    return DELEGATABLE_CAPABILITY_SET.has(normalized);
  }

  function canViewTeammateHand(presetId, viewerSeat, ownerSeat) {
    if (!viewerSeat || !ownerSeat) return false;
    if (isSeatEliminated(viewerSeat) || isSeatEliminated(ownerSeat)) return false;
    if (viewerSeat.id === ownerSeat.id) return true;
    if (getTeamCount(presetId) === 0) return false;

    const viewerTeam =
      typeof viewerSeat.team === 'string' && viewerSeat.team
        ? viewerSeat.team
        : getTeamName(getTeamIndex(presetId, viewerSeat.seatIndex));
    const ownerTeam =
      typeof ownerSeat.team === 'string' && ownerSeat.team
        ? ownerSeat.team
        : getTeamName(getTeamIndex(presetId, ownerSeat.seatIndex));

    return Boolean(viewerTeam && ownerTeam && viewerTeam === ownerTeam);
  }

  function filterActionLogEntry(entry, viewerRole, viewerSeatId) {
    const safeEntry = entry && typeof entry === 'object' ? entry : { publicText: '' };
    const publicText = typeof safeEntry.publicText === 'string' ? safeEntry.publicText : '';
    const privateText =
      typeof safeEntry.privateText === 'string' && safeEntry.privateText.length > 0
        ? safeEntry.privateText
        : null;
    const spectatorText =
      typeof safeEntry.spectatorText === 'string' && safeEntry.spectatorText.length > 0
        ? safeEntry.spectatorText
        : null;
    const role = viewerRole === 'me' || viewerRole === 'table' || viewerRole === 'spectator'
      ? viewerRole
      : 'spectator';

    let text = publicText;
    let privateVisible = false;
    let redacted = false;

    if (role === 'me') {
      const canSeePrivate =
        privateText !== null &&
        (!safeEntry.privateTo ||
          (typeof viewerSeatId === 'string' && safeEntry.privateTo === viewerSeatId));
      if (canSeePrivate) {
        text = privateText;
        privateVisible = true;
        redacted = false;
      } else {
        text = publicText;
        privateVisible = false;
        redacted = privateText !== null && privateText !== publicText;
      }
    } else if (role === 'table') {
      text = publicText;
      privateVisible = false;
      redacted = privateText !== null && privateText !== publicText;
    } else {
      text = spectatorText !== null ? spectatorText : publicText;
      privateVisible = false;
      redacted =
        (privateText !== null && privateText !== text) ||
        (spectatorText !== null && spectatorText !== publicText);
    }

    const result = {
      text,
      viewerRole: role,
      redacted,
      privateVisible,
    };
    if (safeEntry.id !== undefined) result.id = safeEntry.id;
    if (safeEntry.timestamp !== undefined) result.timestamp = safeEntry.timestamp;
    return Object.freeze(result);
  }

  function getAvailableTabletopModes(presetId) {
    const normalized = normalizePresetId(presetId);
    const hasTeams = getTeamCount(normalized) > 0;
    return Object.freeze(
      TABLETOP_MODES.filter((mode) => {
        if (mode.variantOnly === 'giant') return hasTeams;
        if (mode.variantOnly === 'pin') return normalized === 'pin';
        return true;
      })
    );
  }

  function resolveTabletopMode(presetId, requestedMode) {
    if (typeof requestedMode !== 'string') return 'board';
    const key = requestedMode.trim().toLowerCase();
    const available = getAvailableTabletopModes(presetId);
    return available.some((mode) => mode.id === key) ? key : 'board';
  }

  function normalizeDepthLevel(value, fallback) {
    const fallbackDepth = DEPTH_LEVELS.includes(fallback) ? fallback : 2;
    if (value === null || value === undefined || value === '' || typeof value === 'boolean') {
      return fallbackDepth;
    }
    const n = Number(value);
    return Number.isInteger(n) && DEPTH_LEVELS.includes(n) ? n : fallbackDepth;
  }

  function parseTabletopLaunchParams(search, storedDepth) {
    let params = null;
    try {
      const raw = typeof search === 'string' ? search : '';
      params = new URLSearchParams(raw.startsWith('?') ? raw.slice(1) : raw);
    } catch {
      params = new URLSearchParams();
    }

    const rawPreset = params.get('preset');
    const rawPresetKey = typeof rawPreset === 'string' ? rawPreset.trim().toLowerCase() : '';
    const presetId = normalizePresetId(rawPreset);
    const preset = PRESETS[presetId];

    let seats = preset.defaultSeats;
    if (presetId === 'ffa') {
      const rawSeats = params.get('seats');
      if (rawSeats !== null && rawSeats !== '') {
        const parsed = Number(rawSeats);
        if (Number.isInteger(parsed) && parsed >= preset.minSeats && parsed <= preset.maxSeats) {
          seats = parsed;
        } else {
          seats = rawPresetKey === 'six' ? 6 : preset.defaultSeats;
        }
      } else if (rawPresetKey === 'six') {
        seats = 6;
      }
    }

    const tabletopPresetId =
      presetId === 'ffa' && seats === 6 ? 'six' : preset.tabletopPresetId;
    const baseDepth = normalizeDepthLevel(storedDepth, 2);
    const depth = normalizeDepthLevel(params.get('depth'), baseDepth);
    const mode = resolveTabletopMode(presetId, params.get('mode'));
    const walkthroughs = params.get('walkthroughs') === '1';

    return Object.freeze({
      presetId,
      tabletopPresetId,
      seats,
      depth,
      mode,
      walkthroughs,
    });
  }

  function computeCardPowerToughness(card) {
    if (!card || typeof card !== 'object') return null;
    const rawPower = card.basePower !== undefined ? card.basePower : card.power;
    const rawToughness = card.baseToughness !== undefined ? card.baseToughness : card.toughness;
    if (rawPower === undefined || rawPower === null || rawToughness === undefined || rawToughness === null) {
      return null;
    }
    if (typeof rawPower === 'boolean' || typeof rawToughness === 'boolean') return null;
    if (rawPower === '' || rawToughness === '') return null;
    const basePower = Number(rawPower);
    const baseToughness = Number(rawToughness);
    if (!Number.isFinite(basePower) || !Number.isFinite(baseToughness)) return null;

    let deltaPower = Number.isFinite(Number(card.powerMod)) ? Number(card.powerMod) : 0;
    let deltaToughness = Number.isFinite(Number(card.toughnessMod)) ? Number(card.toughnessMod) : 0;

    if (card.counters && typeof card.counters === 'object') {
      for (const name of Object.keys(card.counters)) {
        const count = Number(card.counters[name]);
        if (!Number.isFinite(count) || count === 0) continue;
        const match = /^([+-]?\d+)\/([+-]?\d+)$/.exec(name.trim());
        if (!match) continue;
        deltaPower += Number(match[1]) * count;
        deltaToughness += Number(match[2]) * count;
      }
    }

    const power = basePower + deltaPower;
    const toughness = baseToughness + deltaToughness;
    const netDelta = deltaPower + deltaToughness;
    const trend =
      deltaPower > 0 || deltaToughness > 0
        ? deltaPower < 0 || deltaToughness < 0
          ? netDelta > 0
            ? 'up'
            : netDelta < 0
              ? 'down'
              : 'neutral'
          : 'up'
        : deltaPower < 0 || deltaToughness < 0
          ? 'down'
          : 'neutral';

    return Object.freeze({
      basePower,
      baseToughness,
      power,
      toughness,
      deltaPower,
      deltaToughness,
      trend,
    });
  }

  function formatDelegatedActor(delegateName, ownerName) {
    const delegate = typeof delegateName === 'string' && delegateName.trim() ? delegateName.trim() : 'Delegate';
    const owner = typeof ownerName === 'string' && ownerName.trim() ? ownerName.trim() : 'Player';
    return `${delegate} for ${owner}`;
  }

  function filterTableCommands(commands, query) {
    if (!Array.isArray(commands)) return Object.freeze([]);
    const q = typeof query === 'string' ? query.trim().toLowerCase() : '';
    if (!q) return Object.freeze(commands.slice());
    return Object.freeze(
      commands.filter((cmd) => {
        if (!cmd || typeof cmd !== 'object') return false;
        const hay = `${cmd.group || ''} ${cmd.label || ''} ${cmd.keywords || ''}`.toLowerCase();
        return hay.includes(q);
      })
    );
  }

  globalThis.DeckLabVariantRules = Object.freeze({
    PRESETS,
    PRESET_ORDER,
    TEAM_NAMES,
    DELEGATABLE_CAPABILITIES,
    TABLETOP_MODES,
    DEPTH_LEVELS,
    normalizePresetId,
    getPreset,
    validateFfaSeats,
    getTeamIndex,
    getTeamCount,
    getTeamName,
    getPinnacleRelationships,
    evaluatePinnacleOutcome,
    getDamageSeverity,
    evaluateThresholdNotices,
    selectEliminationCleanupCards,
    isDelegationCapabilityAllowed,
    canViewTeammateHand,
    filterActionLogEntry,
    getAvailableTabletopModes,
    resolveTabletopMode,
    normalizeDepthLevel,
    parseTabletopLaunchParams,
    computeCardPowerToughness,
    formatDelegatedActor,
    filterTableCommands,
  });
})();
