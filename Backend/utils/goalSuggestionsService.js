const mongoose = require("mongoose");
const GoalSuggestion = require("../models/GoalSuggestion");
const Program = require("../models/Program");
const Service = require("../models/Service");

const normalizeText = (value = "") =>
  String(value || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

const escapeRegex = (str = "") =>
  String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// AI-curated clinical therapy goal phrase bank per service category
const PHRASE_BANK = {
  speech: [
    "Maintain eye contact during verbal interaction for 5 seconds",
    "Follow 2-step verbal instructions without physical prompts",
    "Express basic needs using 2 to 3 word phrases",
    "Imitate simple speech sounds and consonant-vowel syllables",
    "Identify and name 20 common everyday objects and pictures",
    "Respond to own name when called from across the room",
    "Answer simple Wh-questions (who, what, where) during play",
    "Take 3 conversational turns with therapist or peer",
    "Use functional gestures or AAC to request preferred items",
    "Improve clear articulation of target age-appropriate sounds",
    "Point to named body parts and familiar family members",
    "Retell a short 3-picture story sequence in order",
  ],
  aba: [
    "Sit attentively at table and complete a 5-minute task",
    "Follow 1-step compliance instructions with minimal prompting",
    "Reduce tantrum or escape behaviors using functional communication",
    "Wait calmly for 30 seconds after requesting a preferred item",
    "Imitate 5 gross motor and object actions on request",
    "Match identical pictures, colors, and shapes independently",
    "Transition smoothly between activities with a visual timer",
    "Request a break appropriately instead of showing frustration",
    "Complete a 3-step token board to earn reinforcement",
    "Respond appropriately to 'stop' and 'come here' safety cues",
    "Engage in parallel play beside a peer for 5 minutes",
    "Sort familiar objects by category (animals, food, clothes)",
  ],
  occupational: [
    "Hold crayon or pencil using a functional tripod grasp",
    "Improve bilateral hand coordination during cutting and beading",
    "Tolerate diverse tactile sensory textures without distress",
    "Complete independent dressing skills (buttons, zippers, shoes)",
    "Maintain upright seated posture during tabletop tasks",
    "Trace straight lines, curves, and simple geometric shapes",
    "Use spoon and fork independently with minimal spilling",
    "Regulate sensory arousal using structured movement breaks",
    "Stack 8 to 10 blocks with controlled hand-eye coordination",
    "Complete age-appropriate pegboard and shape-sorter puzzles",
    "Demonstrate hand washing and basic self-care routine steps",
    "Improve visual-motor tracking when copying letters or patterns",
  ],
  physio: [
    "Improve static and dynamic standing balance for 30 seconds",
    "Walk independently along a straight line with heel-toe gait",
    "Ascend and descend stairs using alternating feet with support",
    "Strengthen core and trunk stability during seated exercises",
    "Improve bilateral lower-limb coordination during ball kicking",
    "Increase ankle and hamstring range of motion through stretching",
    "Transition smoothly from floor sitting to standing independently",
    "Jump forward with both feet together maintaining balance",
    "Catch and throw a medium ball from 5 feet away",
    "Walk across uneven or soft surfaces without losing balance",
    "Improve postural alignment during walking and sitting",
    "Build endurance for 10 minutes of active gross-motor play",
  ],
  inclusive: [
    "Recognize and match uppercase and lowercase alphabet letters",
    "Count objects accurately from 1 to 20 using one-to-one correspondence",
    "Follow classroom routines and visual schedule independently",
    "Raise hand and wait for turn during group learning activities",
    "Identify primary and secondary colors and basic shapes",
    "Write own first name legibly with proper letter spacing",
    "Read and comprehend simple sight words and short sentences",
    "Complete a 10-minute structured worksheet with minimal redirection",
    "Share classroom materials cooperatively with a peer",
    "Perform basic single-digit addition using visual counters",
    "Listen to a 5-minute story and answer 2 comprehension questions",
    "Pack and organize personal school supplies after class",
  ],
  psychology: [
    "Identify and label basic emotions (happy, sad, angry, calm)",
    "Use deep breathing or calm-down strategies when upset",
    "Initiate friendly greeting with peers and familiar adults",
    "Practice sharing and turn-taking during structured board games",
    "Recognize personal space boundaries during group play",
    "Express feelings using simple 'I feel...' statements",
    "Cope with minor routine changes using visual preparation",
    "Build frustration tolerance during challenging tasks",
  ],
  general: [
    "Maintain focused attention on a structured activity for 5 minutes",
    "Follow 1 to 2 step directions with minimal verbal prompts",
    "Demonstrate positive engagement and turn-taking during sessions",
    "Transition calmly between therapy tasks using visual cues",
    "Communicate choices and basic needs clearly during play",
    "Complete assigned session tasks with increasing independence",
    "Respond consistently to therapist cues and positive reinforcement",
    "Generalize learned session skills with parents at home",
  ],
};

const pickBankKeyForService = (serviceName = "") => {
  const lower = normalizeText(serviceName);
  if (/(speech|language|slp|articulation|communication|verbal)/.test(lower)) return "speech";
  if (/(aba|behavior|behaviour|autism)/.test(lower)) return "aba";
  if (/(occupational|\bot\b|sensory|fine motor|adl)/.test(lower)) return "occupational";
  if (/(physio|physical|\bpt\b|gross motor|mobility|rehab)/.test(lower)) return "physio";
  if (/(inclusive|education|academic|school|learning|special ed)/.test(lower)) return "inclusive";
  if (/(psych|counsel|social|emotion|play therapy|cognitive)/.test(lower)) return "psychology";
  return "general";
};

const seededServiceNames = new Set();
let initialBulkSeedPromise = null;

const seedPresetsForService = async (serviceName, serviceId = null) => {
  const cleanName = String(serviceName || "").trim();
  const serviceNameLower = normalizeText(cleanName);
  if (!serviceNameLower || seededServiceNames.has(serviceNameLower)) return;

  const bankKey = pickBankKeyForService(cleanName);
  const phrases = PHRASE_BANK[bankKey] || PHRASE_BANK.general;
  const validServiceId =
    serviceId && mongoose.isValidObjectId(serviceId)
      ? new mongoose.Types.ObjectId(serviceId)
      : null;

  const ops = phrases.map((title) => ({
    updateOne: {
      filter: {
        serviceNameLower,
        normalizedTitle: normalizeText(title),
      },
      update: {
        $setOnInsert: {
          serviceId: validServiceId,
          serviceName: cleanName,
          serviceNameLower,
          title,
          normalizedTitle: normalizeText(title),
          source: "preset",
          usageCount: 0,
          isActive: true,
        },
      },
      upsert: true,
    },
  }));

  if (ops.length > 0) {
    await GoalSuggestion.bulkWrite(ops, { ordered: false }).catch(() => {});
  }
  seededServiceNames.add(serviceNameLower);
};

const ensureAllActiveServicesSeeded = async () => {
  if (!initialBulkSeedPromise) {
    initialBulkSeedPromise = (async () => {
      try {
        const services = await Service.find({ isActive: true })
          .select("_id label")
          .lean();
        for (const svc of services) {
          if (svc?.label) {
            await seedPresetsForService(svc.label, svc._id);
          }
        }
      } catch (err) {
        console.error("ensureAllActiveServicesSeeded error:", err?.message);
      }
    })();
  }
  return initialBulkSeedPromise;
};

const recordClinicGoalSuggestions = async ({
  serviceId = null,
  serviceName = "",
  titles = [],
}) => {
  const cleanName = String(serviceName || "").trim();
  const serviceNameLower = normalizeText(cleanName);
  if (!serviceNameLower || !Array.isArray(titles) || titles.length === 0) return;

  const validServiceId =
    serviceId && mongoose.isValidObjectId(serviceId)
      ? new mongoose.Types.ObjectId(serviceId)
      : null;

  const uniqueTitles = [];
  const seen = new Set();
  for (const raw of titles) {
    const title = String(raw || "").trim().replace(/\s+/g, " ");
    const norm = normalizeText(title);
    if (!title || title.length < 3 || seen.has(norm)) continue;
    seen.add(norm);
    uniqueTitles.push({ title, norm });
  }

  if (!uniqueTitles.length) return;

  const ops = uniqueTitles.map(({ title, norm }) => ({
    updateOne: {
      filter: { serviceNameLower, normalizedTitle: norm },
      update: {
        $set: {
          serviceName: cleanName,
          serviceNameLower,
          title,
          normalizedTitle: norm,
          source: "clinic",
          isActive: true,
          ...(validServiceId ? { serviceId: validServiceId } : {}),
        },
        $inc: { usageCount: 1 },
      },
      upsert: true,
    },
  }));

  await GoalSuggestion.bulkWrite(ops, { ordered: false }).catch((err) => {
    console.error("recordClinicGoalSuggestions error:", err?.message);
  });
};

const getGoalSuggestionsForService = async ({
  serviceName = "",
  serviceId = null,
  q = "",
  exclude = [],
  limit = 4,
}) => {
  await ensureAllActiveServicesSeeded();

  let resolvedName = String(serviceName || "").trim();
  let resolvedServiceId = serviceId || null;

  if (!resolvedName && resolvedServiceId && mongoose.isValidObjectId(resolvedServiceId)) {
    const svc = await Service.findById(resolvedServiceId).select("_id label").lean();
    if (svc) {
      resolvedName = svc.label;
      resolvedServiceId = svc._id;
    }
  }

  if (resolvedName) {
    await seedPresetsForService(resolvedName, resolvedServiceId);
  }

  const serviceNameLower = normalizeText(resolvedName);
  const queryNorm = normalizeText(q);
  const queryTokens = queryNorm ? queryNorm.split(" ").filter(Boolean) : [];
  const excludeSet = new Set(
    (Array.isArray(exclude) ? exclude : [])
      .map((item) => normalizeText(item))
      .filter(Boolean)
  );

  // 1) Fetch from GoalSuggestion collection (seeded presets + learned clinic goals)
  const suggestionFilter = { isActive: true };
  if (serviceNameLower) {
    suggestionFilter.serviceNameLower = serviceNameLower;
  }

  const dbSuggestions = await GoalSuggestion.find(suggestionFilter)
    .select("title normalizedTitle source usageCount updatedAt")
    .lean();

  // Merge map keyed by normalizedTitle
  const merged = new Map();
  for (const item of dbSuggestions) {
    const norm = item.normalizedTitle || normalizeText(item.title);
    if (!norm || excludeSet.has(norm)) continue;
    merged.set(norm, {
      title: item.title,
      normalizedTitle: norm,
      source: item.source === "clinic" ? "clinic" : "preset",
      usageCount: Number(item.usageCount || 0),
    });
  }

  // 2) Also harvest historical approved Program goals for this same service
  if (resolvedName || resolvedServiceId) {
    const progMatch = {
      approvalStatus: { $in: ["approved", null] },
      "programGoals.0": { $exists: true },
    };
    if (resolvedServiceId && mongoose.isValidObjectId(resolvedServiceId) && resolvedName) {
      progMatch.$or = [
        { serviceId: new mongoose.Types.ObjectId(resolvedServiceId) },
        { programName: new RegExp(`^${escapeRegex(resolvedName)}$`, "i") },
      ];
    } else if (resolvedName) {
      progMatch.programName = new RegExp(`^${escapeRegex(resolvedName)}$`, "i");
    }

    const recentPrograms = await Program.find(progMatch)
      .sort({ updatedAt: -1 })
      .limit(120)
      .select("programGoals.title")
      .lean();

    for (const prog of recentPrograms) {
      for (const goal of prog.programGoals || []) {
        const cleanTitle = String(goal?.title || "").trim().replace(/\s+/g, " ");
        const norm = normalizeText(cleanTitle);
        if (!norm || cleanTitle.length < 3 || excludeSet.has(norm)) continue;

        const existing = merged.get(norm);
        if (existing) {
          existing.source = "clinic";
          existing.usageCount = Math.max(existing.usageCount, 1) + 1;
        } else {
          merged.set(norm, {
            title: cleanTitle,
            normalizedTitle: norm,
            source: "clinic",
            usageCount: 1,
          });
        }
      }
    }
  }

  let candidates = Array.from(merged.values());

  // 3) Keyword filter if user is typing
  if (queryTokens.length > 0) {
    candidates = candidates.filter((item) =>
      queryTokens.every((tok) => item.normalizedTitle.includes(tok))
    );
  }

  // 4) Score & rank
  const scored = candidates.map((item) => {
    let score = 0;
    if (queryNorm) {
      if (item.normalizedTitle.startsWith(queryNorm)) score += 100;
      else if (item.normalizedTitle.includes(` ${queryNorm}`)) score += 60;
      else if (item.normalizedTitle.includes(queryNorm)) score += 35;
      else score += 15;
    }
    // Prioritize clinic/recent goals slightly while keeping top presets visible
    if (item.source === "clinic") score += 25 + Math.min(item.usageCount * 3, 40);
    return { ...item, _score: score };
  });

  scored.sort((a, b) => {
    if (b._score !== a._score) return b._score - a._score;
    if (b.usageCount !== a.usageCount) return b.usageCount - a.usageCount;
    return a.title.localeCompare(b.title);
  });

  const maxResults = Math.min(Math.max(Number(limit) || 4, 1), 12);

  // When not typing (default 4 suggestions), blend up to 2 Recent + remaining Suggestion so user gets both!
  let selected = scored;
  if (!queryNorm && maxResults >= 3) {
    const recentItems = scored.filter((x) => x.source === "clinic");
    const presetItems = scored.filter((x) => x.source === "preset");
    if (recentItems.length > 0 && presetItems.length > 0) {
      const takeRecent = recentItems.slice(0, Math.min(2, maxResults - 1));
      const takePreset = presetItems.slice(0, maxResults - takeRecent.length);
      selected = [...takeRecent, ...takePreset];
      if (selected.length < maxResults) {
        const used = new Set(selected.map((x) => x.normalizedTitle));
        for (const extra of scored) {
          if (selected.length >= maxResults) break;
          if (!used.has(extra.normalizedTitle)) selected.push(extra);
        }
      }
    }
  }

  return selected.slice(0, maxResults).map((item) => ({
    title: item.title,
    tag: item.source === "clinic" ? "Recent" : "Suggestion",
    source: item.source,
    usageCount: item.usageCount,
  }));
};

module.exports = {
  ensureAllActiveServicesSeeded,
  seedPresetsForService,
  recordClinicGoalSuggestions,
  getGoalSuggestionsForService,
};
