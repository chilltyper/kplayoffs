const DATA_BASE = "https://kplayoffs.online/data";

const STATISTICS = {
  totalRaces: "Total Races",
  avgWpm: "Average WPM",
  avgAccuracy: "Average Accuracy",
  duelsPlayed: "Duels Played",
  seasonsPlayed: "Seasons Played",
  avgRacesPerDuel: "Average Races per Duel",
  avgRacesPerSeason: "Average Races per Season"
};

const SEASONS = [
  "Alpha",
  "Season 1",
  "Season 2",
  "Season 3",
  "Season 4",
  "Season 5",
  "Season 6",
  "Season 7",
  "Season 8",
  "Season 9"
];

const FOOTER = {
  text: "KPLAYOFFS · Klavia Playoff Statistics"
};

function response(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json"
    }
  });
}

function number(value) {
  return Number(value || 0).toLocaleString("en-US");
}

function decimal(value, places = 1) {
  return value == null ? "—" : Number(value).toFixed(places);
}

function accuracy(value) {
  return value == null ? "—" : `${Number(value).toFixed(2)}%`;
}

function cleanName(player) {
  return String(player.displayName || player.userName || "Unknown")
    .replace(/([\\_*~`|>])/g, "\\$1")
    .slice(0, 80);
}

function embed(title, description = "", fields = []) {
  return {
    title,
    description,
    color: 0xC5A15B,
    fields,
    footer: FOOTER
  };
}

function message(content, ephemeral = false) {
  return {
    type: 4,
    data: {
      content,
      ...(ephemeral ? { flags: 64 } : {})
    }
  };
}

async function getJSON(path) {
  const result = await fetch(`${DATA_BASE}/${path}`);

  if (!result.ok) {
    throw new Error(`Could not load ${path} (${result.status}).`);
  }

  return result.json();
}

async function getPlayers() {
  const data = await getJSON("discord-players.json");
  return data.players || [];
}

async function findPlayer(players, query) {
  const value = String(query || "").trim().toLowerCase();

  if (!value) return [];

  const exactId = players.find(
    player => player.racerId === value
  );

  if (exactId) return [exactId];

  const exactUsername = players.filter(
    player => player.userName.toLowerCase() === value
  );

  if (exactUsername.length) return exactUsername;

  const exactName = players.filter(
    player => player.displayName.toLowerCase() === value
  );

  if (exactName.length) return exactName;

  return players.filter(player =>
    player.displayName.toLowerCase().includes(value) ||
    player.userName.toLowerCase().includes(value)
  );
}

function sortPlayers(players, stat, limit = null) {
  const sorted = [...players];

  sorted.sort((a, b) => {
    const av = a[stat];
    const bv = b[stat];

    if (av == null && bv != null) return 1;
    if (bv == null && av != null) return -1;
    if (av == null && bv == null) return 0;

    const comparison =
      typeof av === "number" && typeof bv === "number"
        ? av - bv
        : String(av).localeCompare(String(bv), undefined, {
            numeric: true,
            sensitivity: "base"
          });

    if (comparison !== 0) return -comparison;

    return (
      b.totalRaces - a.totalRaces ||
      a.displayName.localeCompare(b.displayName)
    );
  });

  const limited = limit === null ? sorted : sorted.slice(0, limit);

  return limited.map((player, index) => ({
    ...player,
    rank: index + 1
  }));
}

function playerFields(player) {
  return [
    {
      name: "Total Races",
      value: number(player.totalRaces),
      inline: true
    },
    {
      name: "Average WPM",
      value: decimal(player.avgWpm),
      inline: true
    },
    {
      name: "Accuracy",
      value: accuracy(player.avgAccuracy),
      inline: true
    },
    {
      name: "Duels Played",
      value: number(player.duelsPlayed),
      inline: true
    },
    {
      name: "Seasons Played",
      value: number(player.seasonsPlayed),
      inline: true
    },
    {
      name: "Teams",
      value: player.teams?.join(", ") || "—",
      inline: true
    }
  ];
}

function playerDescription(player) {
  return [
    `**Username:** ${player.userName || "—"}`,
    `**Racer ID:** ${player.racerId}`,
  ].join("\n");
}

function playerEmbed(player) {
  return {
    ...embed(
      cleanName(player),
      playerDescription(player),
      playerFields(player)
    )
  };
}

function leaderboardComponents(stat, page, userId, expires, totalPlayers) {
  const totalPages = Math.ceil(totalPlayers / 10);

  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 2,
          label: "Previous",
          custom_id: `lb:${stat}:${page - 1}:${userId}:${expires}`,
          disabled: page <= 0
        },
        {
          type: 2,
          style: 2,
          label: "Next",
          custom_id: `lb:${stat}:${page + 1}:${userId}:${expires}`,
          disabled: page >= totalPages - 1
        }
      ]
    }
  ];
}

function leaderboardEmbed(players, stat, page) {
  const sorted = sortPlayers(players, stat);
  const totalPages = Math.ceil(sorted.length / 10);
  const start = page * 10;

  const lines = sorted.slice(start, start + 10).map(player => {
    let value = "";

    if (stat === "avgWpm") value = `${decimal(player[stat])} WPM`;
    else if (stat === "avgAccuracy") value = accuracy(player[stat]);
    else value = number(player[stat]);

    return `**${player.rank}.** ${cleanName(player)} — ${value}`;
  });

  return {
    ...embed(
      `All-Time Playoff Leaderboard · ${STATISTICS[stat]}`,
      lines.join("\n")
    ),
    footer: {
      text: `${sorted.length} players · Page ${page + 1}/${totalPages}`
    }
  };
}

function getOption(options, name) {
  return options?.find(option => option.name === name)?.value;
}

function getUserId(interaction) {
  return interaction.member?.user?.id || interaction.user?.id;
}

async function handleAutocomplete(interaction) {
  const players = await getPlayers();
  const focused = interaction.data.options.find(option => option.focused);
  const query = String(focused?.value || "").toLowerCase();

  const matches = query
    ? players.filter(player =>
        player.racerId.includes(query) ||
        player.displayName.toLowerCase().includes(query) ||
        player.userName.toLowerCase().includes(query)
      )
    : sortPlayers(players, "totalRaces").slice(0, 25);

  return response({
    type: 8,
    data: {
      choices: matches.slice(0, 25).map(player => ({
        name: `${player.displayName} (@${player.userName}) · ID ${player.racerId}`.slice(0, 100),
        value: player.racerId
      }))
    }
  });
}

async function handlePlayer(interaction) {
  const players = await getPlayers();
  const query = getOption(interaction.data.options, "player");
  const matches = await findPlayer(players, query);

  if (!matches.length) return message("No player found matching that search.");

  if (matches.length > 1) {
    return message("Multiple players found. Please use autocomplete to select the correct player.");
  }

  return response({
    type: 4,
    data: {
      embeds: [playerEmbed(matches[0])]
    }
  });
}

async function handleLeaderboard(interaction) {
  const players = await getPlayers();
  const stat = getOption(interaction.data.options, "stat");

  if (!STATISTICS[stat]) return message("Invalid leaderboard statistic.");

  const page = 0;
  const expires = Math.floor(Date.now() / 1000) + 300;
  const userId = getUserId(interaction);

  return response({
    type: 4,
    data: {
      embeds: [leaderboardEmbed(players, stat, page)],
      components: leaderboardComponents(stat, page, userId, expires, players.length)
    }
  });
}

async function handleButton(interaction) {
  const customId = interaction.data.custom_id;
  const parts = customId.split(":");

  if (parts.length !== 5 || parts[0] !== "lb") {
    return message("This button is no longer valid.", true);
  }

  const [, stat, pageText, ownerId, expiryText] = parts;
  const page = Number(pageText);
  const expires = Number(expiryText);

  if (getUserId(interaction) !== ownerId) {
    return message("Only the person who requested this leaderboard can use these buttons.", true);
  }

  if (Date.now() / 1000 > expires) {
    return message("These leaderboard buttons have expired. Run `/leaderboard` again.", true);
  }

  const players = await getPlayers();
  const totalPages = Math.ceil(players.length / 10);

  if (!STATISTICS[stat] || !Number.isInteger(page) || page < 0 || page >= totalPages) {
    return message("Invalid leaderboard page.", true);
  }

  return response({
    type: 7,
    data: {
      embeds: [leaderboardEmbed(players, stat, page)],
      components: leaderboardComponents(stat, page, ownerId, expires)
    }
  });
}

async function handleDuel(interaction) {
  const options = interaction.data.options;
  const id = getOption(options, "id");
  const sort = getOption(options, "sort") || "races";

  const data = await getJSON(`discord-duels/${id}.json`);

  const racers = (data.racers || [])
    .filter(racer => Number(racer.races) > 0)
    .sort((a, b) => {
      const comparison = Number(b[sort] || 0) - Number(a[sort] || 0);
      return comparison || a.userName.localeCompare(b.userName);
    })
    .slice(0, 10);

  if (!racers.length) return message("No results found for that duel.");

  const lines = racers.map((racer, index) =>
    `**${index + 1}.** ${cleanName(racer)} — ${number(racer.races)} races · ${decimal(racer.wpm)} WPM · ${accuracy(racer.accuracy)}`
  );

  return response({
    type: 4,
    data: {
      embeds: [
        {
          ...embed(
            `${data.season} · Duel ${id}`,
            lines.join("\n")
          )
        }
      ]
    }
  });
}

async function handleSeason(interaction) {
  const options = interaction.data.options;
  const season = getOption(options, "name");
  const stat = getOption(options, "stat") || "totalRaces";

  if (!SEASONS.includes(season) || !STATISTICS[stat]) {
    return message("Invalid season or statistic.");
  }

  const data = await getJSON("discord-seasons.json");
  const seasonData = data.seasons?.[season];

  if (!seasonData) return message("Season data not found.");

  const sorted = sortPlayers(seasonData.players, stat, 10);

  const lines = sorted.map(player => {
    let value = number(player[stat]);

    if (stat === "avgWpm") value = `${decimal(player[stat])} WPM`;
    if (stat === "avgAccuracy") value = accuracy(player[stat]);

    return `**${player.rank}.** ${cleanName(player)} — ${value}`;
  });

  return response({
    type: 4,
    data: {
      embeds: [
        embed(
          `${season} · ${STATISTICS[stat]}`,
          lines.join("\n")
        )
      ]
    }
  });
}

async function handleCompare(interaction) {
  const players = await getPlayers();
  const options = interaction.data.options;

  const first = await findPlayer(players, getOption(options, "player1"));
  const second = await findPlayer(players, getOption(options, "player2"));

  if (first.length !== 1 || second.length !== 1) {
    return message("One or both players could not be identified. Please select both players using autocomplete.");
  }

  if (first[0].racerId === second[0].racerId) {
    return message("Please select two different players.");
  }

  const a = first[0];
  const b = second[0];

  const fields = [
    {
      name: cleanName(a),
      value: [
        `**Races:** ${number(a.totalRaces)}`,
        `**WPM:** ${decimal(a.avgWpm)}`,
        `**Accuracy:** ${accuracy(a.avgAccuracy)}`,
        `**Duels:** ${number(a.duelsPlayed)}`
      ].join("\n"),
      inline: true
    },
    {
      name: cleanName(b),
      value: [
        `**Races:** ${number(b.totalRaces)}`,
        `**WPM:** ${decimal(b.avgWpm)}`,
        `**Accuracy:** ${accuracy(b.avgAccuracy)}`,
        `**Duels:** ${number(b.duelsPlayed)}`
      ].join("\n"),
      inline: true
    }
  ];

  return response({
    type: 4,
    data: {
      embeds: [
        embed(
          "KPLAYOFFS Player Comparison",
          `${cleanName(a)} vs ${cleanName(b)}`,
          fields
        )
      ]
    }
  });
}

async function verifySignature(request, publicKey) {
  const signature = request.headers.get("X-Signature-Ed25519");
  const timestamp = request.headers.get("X-Signature-Timestamp");

  if (!signature || !timestamp || !publicKey) return false;

  try {
    const hexToBytes = hex =>
      new Uint8Array(hex.match(/.{1,2}/g).map(byte => parseInt(byte, 16)));

    const key = await crypto.subtle.importKey(
      "raw",
      hexToBytes(publicKey),
      { name: "Ed25519" },
      false,
      ["verify"]
    );

    const body = await request.clone().text();

    return await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      hexToBytes(signature),
      new TextEncoder().encode(timestamp + body)
    );
  } catch {
    return false;
  }
}

export async function handleDiscordInteraction(request, env) {
  console.log("Discord interaction received:", {
    method: request.method,
    hasSignature: !!request.headers.get("X-Signature-Ed25519"),
    hasTimestamp: !!request.headers.get("X-Signature-Timestamp"),
    publicKeyConfigured: !!env.DISCORD_PUBLIC_KEY,
    publicKeyLength: env.DISCORD_PUBLIC_KEY?.length
  });

  const validSignature = await verifySignature(
    request,
    env.DISCORD_PUBLIC_KEY
  );

  console.log("Discord signature valid:", validSignature);

  if (!validSignature) {
    return response({ error: "Invalid request signature." }, 401);
  }

  try {
    const interaction = await request.json();

    if (interaction.type === 1) {
      return response({ type: 1 });
    }

    if (interaction.type === 4) {
      return handleAutocomplete(interaction);
    }

    if (interaction.type === 3) {
      return handleButton(interaction);
    }

    if (interaction.type !== 2) {
      return message("Unsupported interaction.");
    }

    switch (interaction.data.name) {
      case "player":
        return await handlePlayer(interaction);

      case "leaderboard":
        return await handleLeaderboard(interaction);

      case "duel":
        return await handleDuel(interaction);

      case "season":
        return await handleSeason(interaction);

      case "compare":
        return await handleCompare(interaction);

      default:
        return message("Unknown command.");
    }
  } catch (error) {
    console.error("Discord interaction error:", error);

    return message(
      "Something went wrong while retrieving KPLAYOFFS statistics."
    );
  }
}
