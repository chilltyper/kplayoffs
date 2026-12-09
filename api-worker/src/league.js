import {
  createSession,
  verifySession,
  sessionCookie,
  clearSessionCookie
} from "./league-auth.js";

const ALLOWED_ORIGINS = [
  "http://localhost:8000",
  "https://kplayoffs.online",
  "https://www.kplayoffs.online"
];

function jsonResponse(data, status = 200, request, extraHeaders = {}) {
  const origin = request?.headers.get("Origin");

  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders
  };

  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Credentials"] = "true";
    headers["Vary"] = "Origin";
  }

  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers
  });
}

function getCookie(request, name) {
  const cookieHeader = request.headers.get("Cookie") || "";

  const cookie = cookieHeader
    .split(";")
    .map(part => part.trim())
    .find(part => part.startsWith(`${name}=`));

  return cookie ? cookie.slice(name.length + 1) : null;
}

async function passwordMatches(input, expected) {
  const encoder = new TextEncoder();

  const inputHash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", encoder.encode(input))
  );

  const expectedHash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", encoder.encode(expected))
  );

  if (inputHash.length !== expectedHash.length) {
    return false;
  }

  let difference = 0;

  for (let i = 0; i < inputHash.length; i++) {
    difference |= inputHash[i] ^ expectedHash[i];
  }

  return difference === 0;
}

function validateTeam(body) {
  if (!body || typeof body !== "object") {
    return "Invalid team information.";
  }

  if (
    typeof body.name !== "string" ||
    !body.name.trim() ||
    body.name.trim().length > 40
  ) {
    return "Team name must contain 1–40 characters.";
  }

  if (!Array.isArray(body.players) || body.players.length !== 2) {
    return "Every team must have exactly two players.";
  }

  for (const player of body.players) {
    if (
      !player ||
      typeof player.username !== "string" ||
      !player.username.trim() ||
      typeof player.leagueName !== "string" ||
      !player.leagueName.trim()
    ) {
      return "Both players need a Klavia username and League display name.";
    }

    if (
      player.username.trim().length > 100 ||
      player.leagueName.trim().length > 100
    ) {
      return "One or more player fields are too long.";
    }
  }

  const usernames = body.players.map(player =>
    player.username.trim().toLowerCase()
  );

  if (usernames[0] === usernames[1]) {
    return "The two players must have different Klavia usernames.";
  }

  return null;
}

function generateRoundRobin(teamIds) {
  const rotating = [...teamIds];
  const rounds = [];

  for (let round = 0; round < 19; round++) {
    const fixtures = [];

    for (let i = 0; i < 10; i++) {
      const first = rotating[i];
      const second = rotating[19 - i];

      const home = (round + i) % 2 === 0 ? first : second;
      const away = (round + i) % 2 === 0 ? second : first;

      fixtures.push({
        homeTeamId: home,
        awayTeamId: away
      });
    }

    rounds.push(fixtures);

    // Keep the first team fixed and rotate the others.
    const last = rotating.pop();
    rotating.splice(1, 0, last);
  }

  return rounds;
}

export async function handleLeagueRequest(request, env, url) {
  // Public League team list
  if (
    url.pathname === "/api/league/teams" &&
    request.method === "GET"
  ) {
    try {
      const result = await env.LEAGUE_DB.prepare(`
        SELECT
          teams.id AS team_id,
          teams.name AS team_name,
          players.id AS player_id,
          players.klavia_username,
          players.league_display_name
        FROM teams
        LEFT JOIN players ON players.team_id = teams.id
        ORDER BY teams.name COLLATE NOCASE,
                 players.id
      `).all();

      const teams = new Map();

      for (const row of result.results) {
        if (!teams.has(row.team_id)) {
          teams.set(row.team_id, {
            id: row.team_id,
            name: row.team_name,
            players: []
          });
        }

        if (row.player_id !== null) {
          teams.get(row.team_id).players.push({
            id: row.player_id,
            username: row.klavia_username,
            leagueName: row.league_display_name
          });
        }
      }

      return jsonResponse({
        teams: Array.from(teams.values())
      }, 200, request);
    } catch (error) {
      console.error("League teams query failed:", error);

      return jsonResponse({
        error: "Could not load League teams."
      }, 500, request);
    }
  }

  // Admin login
  if (
    url.pathname === "/api/league/admin/login" &&
    request.method === "POST"
  ) {
    if (!env.LEAGUE_ADMIN_PASSWORD || !env.SESSION_SECRET) {
      return jsonResponse({
        error: "Admin authentication is not configured."
      }, 500, request);
    }

    let body;

    try {
      body = await request.json();
    } catch {
      return jsonResponse({
        error: "Invalid JSON request."
      }, 400, request);
    }

    if (
      typeof body.password !== "string" ||
      body.password.length === 0
    ) {
      return jsonResponse({
        error: "Password is required."
      }, 400, request);
    }

    const validPassword = await passwordMatches(
      body.password,
      env.LEAGUE_ADMIN_PASSWORD
    );

    if (!validPassword) {
      return jsonResponse({
        error: "Incorrect password."
      }, 401, request);
    }

    const token = await createSession(env);

    return jsonResponse({
      ok: true,
      authenticated: true
    }, 200, request, {
      "Set-Cookie": sessionCookie(token, request)
    });
  }

  // Check current admin session
  if (
    url.pathname === "/api/league/admin/session" &&
    request.method === "GET"
  ) {
    try {
      const token = getCookie(request, "league_session");
      const authenticated = await verifySession(token, env);

      return jsonResponse({
        authenticated
      }, 200, request);
    } catch {
      return jsonResponse({
        authenticated: false
      }, 200, request);
    }
  }

  // Admin logout
  if (
    url.pathname === "/api/league/admin/logout" &&
    request.method === "POST"
  ) {
    return jsonResponse({
      ok: true,
      authenticated: false
    }, 200, request, {
      "Set-Cookie": clearSessionCookie(request)
    });
  }


  // =========================================
  // LEAGUE SETTINGS
  // =========================================

  const settingsPath = url.pathname;

  const isPublicSettings =
    settingsPath === "/api/league/settings" &&
    request.method === "GET";

  const isAdminSettings =
    settingsPath === "/api/league/admin/settings" &&
    ["GET", "PUT"].includes(request.method);

  if (isPublicSettings || isAdminSettings) {
    // Admin settings require an allowed origin and valid session.
    if (isAdminSettings) {
      const origin = request.headers.get("Origin");

      if (!origin || !ALLOWED_ORIGINS.includes(origin)) {
        return jsonResponse({
          error: "Origin not allowed."
        }, 403, request);
      }

      const token = getCookie(request, "league_session");
      const authenticated = await verifySession(token, env);

      if (!authenticated) {
        return jsonResponse({
          error: "Admin authentication required."
        }, 401, request);
      }
    }

    if (request.method === "PUT") {
      let body;

      try {
        body = await request.json();
      } catch {
        return jsonResponse({
          error: "Invalid JSON request."
        }, 400, request);
      }

      const validTiebreakers = [
        "race_difference",
        "races_for",
        "team_name"
      ];

      if (
        typeof body.seasonName !== "string" ||
        !body.seasonName.trim() ||
        body.seasonName.trim().length > 50
      ) {
        return jsonResponse({
          error: "Season name must contain 1–50 characters."
        }, 400, request);
      }

      if (typeof body.raceMonitoringEnabled !== "boolean") {
        return jsonResponse({
          error: "Race monitoring setting must be true or false."
        }, 400, request);
      }

      for (const key of ["winPoints", "drawPoints", "lossPoints"]) {
        if (
          !Number.isInteger(body[key]) ||
          body[key] < 0 ||
          body[key] > 100
        ) {
          return jsonResponse({
            error: "Points must be whole numbers from 0 to 100."
          }, 400, request);
        }
      }

      if (
        !Array.isArray(body.tiebreakers) ||
        body.tiebreakers.length !== validTiebreakers.length ||
        new Set(body.tiebreakers).size !== validTiebreakers.length ||
        !body.tiebreakers.every(value =>
          validTiebreakers.includes(value)
        )
      ) {
        return jsonResponse({
          error: "Invalid tiebreaker order."
        }, 400, request);
      }

      try {
        await env.LEAGUE_DB.prepare(`
          UPDATE league_settings
          SET
            season_name = ?,
            race_monitoring_enabled = ?,
            win_points = ?,
            draw_points = ?,
            loss_points = ?,
            tiebreakers = ?,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = 1
        `).bind(
          body.seasonName.trim(),
          body.raceMonitoringEnabled ? 1 : 0,
          body.winPoints,
          body.drawPoints,
          body.lossPoints,
          JSON.stringify(body.tiebreakers)
        ).run();
      } catch (error) {
        console.error("League settings save failed:", error);

        return jsonResponse({
          error: "Could not save League settings."
        }, 500, request);
      }
    }

    try {
      const settings = await env.LEAGUE_DB.prepare(`
        SELECT
          season_name,
          race_monitoring_enabled,
          win_points,
          draw_points,
          loss_points,
          tiebreakers,
          updated_at
        FROM league_settings
        WHERE id = 1
      `).first();

      if (!settings) {
        return jsonResponse({
          error: "League settings have not been initialized."
        }, 500, request);
      }

      return jsonResponse({
        settings: {
          seasonName: settings.season_name,
          raceMonitoringEnabled:
            Boolean(settings.race_monitoring_enabled),
          winPoints: settings.win_points,
          drawPoints: settings.draw_points,
          lossPoints: settings.loss_points,
          tiebreakers: JSON.parse(settings.tiebreakers),
          updatedAt: settings.updated_at
        }
      }, 200, request);
    } catch (error) {
      console.error("League settings query failed:", error);

      return jsonResponse({
        error: "Could not load League settings."
      }, 500, request);
    }
  }


  // =========================================
  // PROTECTED TEAM MANAGEMENT
  // =========================================


  // =========================================
  // PROTECTED KLAVIA BULK IMPORT
  // =========================================

  const bulkImportPath = url.pathname;

  if (
    bulkImportPath === "/api/league/admin/import/top-players" ||
    bulkImportPath === "/api/league/admin/teams/bulk"
  ) {
    const origin = request.headers.get("Origin");

    if (!origin || !ALLOWED_ORIGINS.includes(origin)) {
      return jsonResponse({ error: "Origin not allowed." }, 403, request);
    }

    const token = getCookie(request, "league_session");
    const authenticated = await verifySession(token, env);

    if (!authenticated) {
      return jsonResponse({ error: "Admin authentication required." }, 401, request);
    }

    // Fetch the top 40 season racers directly from Klavia.
    if (
      bulkImportPath === "/api/league/admin/import/top-players" &&
      request.method === "GET"
    ) {
      if (!env.KLAVIA_API_TOKEN) {
        return jsonResponse({ error: "Klavia API token is not configured." }, 500, request);
      }

      try {
        const response = await fetch(
          "https://klavia.io/api/v1/leaderboards/races?tp=season",
          {
            headers: {
              "Accept": "application/json",
              "Authorization": `Bearer ${env.KLAVIA_API_TOKEN}`
            }
          }
        );

        if (!response.ok) {
          return jsonResponse({
            error: "Klavia leaderboard request failed.",
            upstreamStatus: response.status
          }, 502, request);
        }

        const payload = await response.json();
        const racers = payload?.data?.topRacers;

        if (!Array.isArray(racers)) {
          return jsonResponse({
            error: "Unexpected Klavia leaderboard response."
          }, 502, request);
        }

        const players = racers.slice(0, 40).map((racer, index) => ({
          rank: racer.rank ?? index + 1,
          username: String(racer.userName || "").trim(),
          displayName: String(racer.displayName || racer.userName || "").trim(),
          races: racer.races ?? 0
        }));

        if (players.length !== 40 || players.some(player => !player.username)) {
          return jsonResponse({
            error: `Expected 40 valid leaderboard players, received ${players.length}.`
          }, 502, request);
        }

        return jsonResponse({ players }, 200, request);
      } catch (error) {
        console.error("Klavia bulk-import leaderboard request failed:", error);
        return jsonResponse({
          error: "Could not retrieve the Klavia leaderboard."
        }, 500, request);
      }
    }

    // Import all 20 duos as one database batch.
    if (
      bulkImportPath === "/api/league/admin/teams/bulk" &&
      request.method === "POST"
    ) {
      let body;

      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: "Invalid JSON request." }, 400, request);
      }

      if (!Array.isArray(body?.teams) || body.teams.length !== 20) {
        return jsonResponse({
          error: "The bulk import must contain exactly 20 teams."
        }, 400, request);
      }

      const teamNames = new Set();
      const usernames = new Set();

      for (let index = 0; index < body.teams.length; index++) {
        const team = body.teams[index];
        const validation = validateTeam(team);

        if (validation) {
          return jsonResponse({
            error: `Team ${index + 1}: ${validation}`
          }, 400, request);
        }

        const teamName = team.name.trim().toLowerCase();

        if (teamNames.has(teamName)) {
          return jsonResponse({
            error: `Duplicate team name: ${team.name.trim()}`
          }, 400, request);
        }

        teamNames.add(teamName);

        for (const player of team.players) {
          const username = player.username.trim().toLowerCase();

          if (usernames.has(username)) {
            return jsonResponse({
              error: `Duplicate Klavia username: @${player.username.trim()}`
            }, 400, request);
          }

          usernames.add(username);
        }
      }

      try {
        const count = await env.LEAGUE_DB
          .prepare("SELECT COUNT(*) AS total FROM teams")
          .first();

        if ((count?.total || 0) + body.teams.length > 20) {
          return jsonResponse({
            error: `Only ${20 - (count?.total || 0)} team slots remain.`
          }, 400, request);
        }

        const existingPlayer = await env.LEAGUE_DB
          .prepare(`
            SELECT klavia_username
            FROM players
            WHERE lower(klavia_username) IN (${Array(40).fill("lower(?)").join(", ")})
            LIMIT 1
          `)
          .bind(...body.teams.flatMap(team =>
            team.players.map(player => player.username.trim())
          ))
          .first();

        if (existingPlayer) {
          return jsonResponse({
            error: `Klavia username @${existingPlayer.klavia_username} is already registered.`
          }, 409, request);
        }

        const existingTeam = await env.LEAGUE_DB
          .prepare(`
            SELECT name
            FROM teams
            WHERE lower(name) IN (${Array(20).fill("lower(?)").join(", ")})
            LIMIT 1
          `)
          .bind(...body.teams.map(team => team.name.trim()))
          .first();

        if (existingTeam) {
          return jsonResponse({
            error: `Team name "${existingTeam.name}" is already registered.`
          }, 409, request);
        }

        const statements = [];

        for (const team of body.teams) {
          const teamName = team.name.trim();

          statements.push(
            env.LEAGUE_DB.prepare(
              "INSERT INTO teams (name) VALUES (?)"
            ).bind(teamName)
          );

          for (const player of team.players) {
            statements.push(
              env.LEAGUE_DB.prepare(`
                INSERT INTO players (
                  team_id,
                  klavia_username,
                  league_display_name
                )
                VALUES (
                  (SELECT id FROM teams WHERE name = ?),
                  ?, ?
                )
              `).bind(
                teamName,
                player.username.trim(),
                player.leagueName.trim()
              )
            );
          }
        }

        await env.LEAGUE_DB.batch(statements);

        return jsonResponse({
          ok: true,
          importedTeams: body.teams.length,
          importedPlayers: usernames.size
        }, 201, request);

      } catch (error) {
        console.error("Bulk team import failed:", error);
        return jsonResponse({
          error: "Bulk import failed. No teams were imported. Check for duplicate names or usernames."
        }, 409, request);
      }
    }

    return jsonResponse({ error: "Method not allowed." }, 405, request);
  }

  const teamRoute = url.pathname.match(
    /^\/api\/league\/admin\/teams(?:\/(\d+))?$/
  );

  if (teamRoute) {
    const allowedOrigins = [
      "http://localhost:8000",
      "https://kplayoffs.online",
      "https://www.kplayoffs.online"
    ];

    const origin = request.headers.get("Origin");

    if (!origin || !allowedOrigins.includes(origin)) {
      return jsonResponse({
        error: "Origin not allowed."
      }, 403, request);
    }

    const token = getCookie(request, "league_session");
    const authenticated = await verifySession(token, env);

    if (!authenticated) {
      return jsonResponse({
        error: "Admin authentication required."
      }, 401, request);
    }

    const teamId = teamRoute[1];

    // Create a team
    if (request.method === "POST" && !teamId) {
      let body;

      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: "Invalid JSON request." }, 400, request);
      }

      const validation = validateTeam(body);

      if (validation) {
        return jsonResponse({ error: validation }, 400, request);
      }

      try {
        const count = await env.LEAGUE_DB
          .prepare("SELECT COUNT(*) AS total FROM teams")
          .first();

        if (count.total >= 20) {
          return jsonResponse({
            error: "The League is limited to 20 teams."
          }, 400, request);
        }

        const duplicate = await env.LEAGUE_DB
          .prepare(`
            SELECT klavia_username
            FROM players
            WHERE lower(klavia_username) IN (lower(?), lower(?))
            LIMIT 1
          `)
          .bind(
            body.players[0].username.trim(),
            body.players[1].username.trim()
          )
          .first();

        if (duplicate) {
          return jsonResponse({
            error: `Klavia username @${duplicate.klavia_username} is already registered.`
          }, 409, request);
        }

        await env.LEAGUE_DB.batch([
          env.LEAGUE_DB.prepare(
            "INSERT INTO teams (name) VALUES (?)"
          ).bind(body.name.trim()),

          ...body.players.map(player =>
            env.LEAGUE_DB.prepare(`
              INSERT INTO players (
                team_id,
                klavia_username,
                league_display_name
              )
              VALUES (
                (SELECT id FROM teams WHERE name = ?),
                ?, ?
              )
            `).bind(
              body.name.trim(),
              player.username.trim(),
              player.leagueName.trim()
            )
          )
        ]);

        return jsonResponse({
          ok: true,
          message: "Team created."
        }, 201, request);

      } catch (error) {
        console.error("Team creation failed:", error);

        return jsonResponse({
          error: "Could not create team. Check that the team name and Klavia usernames are unique."
        }, 409, request);
      }
    }

    // Update an existing team
    if (request.method === "PUT" && teamId) {
      let body;

      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: "Invalid JSON request." }, 400, request);
      }

      const validation = validateTeam(body);

      if (validation) {
        return jsonResponse({ error: validation }, 400, request);
      }

      try {
        const existing = await env.LEAGUE_DB
          .prepare("SELECT id FROM teams WHERE id = ?")
          .bind(teamId)
          .first();

        if (!existing) {
          return jsonResponse({ error: "Team not found." }, 404, request);
        }

        const duplicate = await env.LEAGUE_DB
          .prepare(`
            SELECT klavia_username
            FROM players
            WHERE lower(klavia_username) IN (lower(?), lower(?))
              AND team_id != ?
            LIMIT 1
          `)
          .bind(
            body.players[0].username.trim(),
            body.players[1].username.trim(),
            teamId
          )
          .first();

        if (duplicate) {
          return jsonResponse({
            error: `Klavia username @${duplicate.klavia_username} is already registered.`
          }, 409, request);
        }

        const existingPlayers = await env.LEAGUE_DB
          .prepare(`
            SELECT id
            FROM players
            WHERE team_id = ?
            ORDER BY id
          `)
          .bind(teamId)
          .all();

        if (existingPlayers.results.length !== 2) {
          return jsonResponse({
            error: "This team does not have exactly two registered players."
          }, 409, request);
        }

        const playerIds = existingPlayers.results.map(row => row.id);

        await env.LEAGUE_DB.batch([
          env.LEAGUE_DB.prepare(
            "UPDATE teams SET name = ? WHERE id = ?"
          ).bind(body.name.trim(), teamId),

          ...playerIds.map(playerId =>
            env.LEAGUE_DB.prepare(`
              UPDATE players
              SET klavia_username = ?
              WHERE id = ?
            `).bind(`__league_tmp_${teamId}_${playerId}`, playerId)
          ),

          ...body.players.map((player, index) =>
            env.LEAGUE_DB.prepare(`
              UPDATE players
              SET klavia_username = ?,
                  league_display_name = ?
              WHERE id = ?
            `).bind(
              player.username.trim(),
              player.leagueName.trim(),
              playerIds[index]
            )
          )
        ]);

        return jsonResponse({
          ok: true,
          message: "Team updated."
        }, 200, request);

      } catch (error) {
        console.error("Team update failed:", error);

        return jsonResponse({
          error: "Could not update team. Check that the team name and Klavia usernames are unique."
        }, 409, request);
      }
    }

    // Delete a team
    if (request.method === "DELETE" && teamId) {
      try {
        const result = await env.LEAGUE_DB
          .prepare("DELETE FROM teams WHERE id = ?")
          .bind(teamId)
          .run();

        if (!result.meta.changes) {
          return jsonResponse({ error: "Team not found." }, 404, request);
        }

        return jsonResponse({
          ok: true,
          message: "Team deleted."
        }, 200, request);

      } catch (error) {
        console.error("Team deletion failed:", error);

        return jsonResponse({
          error: "Could not delete team."
        }, 500, request);
      }
    }

    return jsonResponse({
      error: "Method not allowed."
    }, 405, request);
  }

    // =========================================
  // ADMIN UPDATE FIXTURE RESULT
  // =========================================

  const fixtureResultMatch = url.pathname.match(
    /^\/api\/league\/admin\/fixtures\/(\d+)\/result$/
  );

  if (fixtureResultMatch && request.method === "PUT") {
    const origin = request.headers.get("Origin");

    if (!origin || !ALLOWED_ORIGINS.includes(origin)) {
      return jsonResponse({ error: "Origin not allowed." }, 403, request);
    }

    const token = getCookie(request, "league_session");
    const authenticated = await verifySession(token, env);

    if (!authenticated) {
      return jsonResponse({
        error: "Admin authentication required."
      }, 401, request);
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON body." }, 400, request);
    }

    if (
      !Number.isSafeInteger(body?.homeRaces) || body.homeRaces < 0 ||
      !Number.isSafeInteger(body?.awayRaces) || body.awayRaces < 0 ||
      typeof body.confirmed !== "boolean"
    ) {
      return jsonResponse({
        error: "Enter valid non-negative whole-number scores."
      }, 400, request);
    }

    const fixtureId = Number(fixtureResultMatch[1]);
    const resultStatus = body.confirmed ? "confirmed" : "pending";
    const resultLocked = body.confirmed ? 1 : 0;

    try {
      const result = await env.LEAGUE_DB.prepare(`
        UPDATE fixtures
        SET home_races = ?,
            away_races = ?,
            result_status = ?,
            result_locked = ?
        WHERE id = ?
      `).bind(
        body.homeRaces,
        body.awayRaces,
        resultStatus,
        resultLocked,
        fixtureId
      ).run();

      if (!result.meta.changes) {
        return jsonResponse({ error: "Fixture not found." }, 404, request);
      }

      return jsonResponse({
        success: true,
        resultStatus,
        resultLocked: Boolean(resultLocked)
      }, 200, request);

    } catch (error) {
      console.error("Could not update fixture result:", error);
      return jsonResponse({
        error: "Could not save the fixture result."
      }, 500, request);
    }
  }


  // =========================================
  // ADMIN MATCHDAY DETAILS
  // =========================================

  if (
    url.pathname === "/api/league/admin/matchdays" &&
    request.method === "GET"
  ) {
    const origin = request.headers.get("Origin");

    if (!origin || !ALLOWED_ORIGINS.includes(origin)) {
      return jsonResponse({
        error: "Origin not allowed."
      }, 403, request);
    }

    const token = getCookie(request, "league_session");
    const authenticated = await verifySession(token, env);

    if (!authenticated) {
      return jsonResponse({
        error: "Admin authentication required."
      }, 401, request);
    }

    try {
      const result = await env.LEAGUE_DB.prepare(`
        SELECT
          m.id AS matchday_id,
          m.matchday_number,
          m.starts_at,
          m.ends_at,
          m.status AS matchday_status,

          f.id AS fixture_id,
          f.status AS fixture_status,
          f.home_races,
          f.away_races,
          f.result_status,
          f.result_locked,

          home.id AS home_id,
          home.name AS home_name,
          away.id AS away_id,
          away.name AS away_name,

          p.id AS player_id,
          p.team_id,
          p.league_display_name,
          COALESCE(rt.races, 0) AS player_races

        FROM matchdays m
        LEFT JOIN fixtures f
          ON f.matchday_id = m.id
        LEFT JOIN teams home
          ON home.id = f.home_team_id
        LEFT JOIN teams away
          ON away.id = f.away_team_id
        LEFT JOIN players p
          ON p.team_id IN (home.id, away.id)
        LEFT JOIN race_totals rt
          ON rt.fixture_id = f.id
          AND rt.player_id = p.id

        ORDER BY
          m.matchday_number,
          f.id,
          p.team_id,
          p.id
      `).all();

      const matchdays = new Map();

      for (const row of result.results) {
        if (!matchdays.has(row.matchday_id)) {
          matchdays.set(row.matchday_id, {
            id: row.matchday_id,
            number: row.matchday_number,
            startsAt: row.starts_at,
            endsAt: row.ends_at,
            status: row.matchday_status,
            fixtures: []
          });
        }

        if (row.fixture_id === null) continue;

        const matchday = matchdays.get(row.matchday_id);

        let fixture = matchday.fixtures.find(
          item => item.id === row.fixture_id
        );

        if (!fixture) {
          fixture = {
            id: row.fixture_id,
            status: row.fixture_status,
            homeRaces: row.home_races,
            awayRaces: row.away_races,
            resultStatus: row.result_status,
            resultLocked: Boolean(row.result_locked),
            home: {
              id: row.home_id,
              name: row.home_name,
              players: []
            },
            away: {
              id: row.away_id,
              name: row.away_name,
              players: []
            }
          };

          matchday.fixtures.push(fixture);
        }

        if (row.player_id !== null) {
          const team = row.team_id === row.home_id
            ? fixture.home
            : fixture.away;

          if (!team.players.some(
            player => player.id === row.player_id
          )) {
            team.players.push({
              id: row.player_id,
              leagueName: row.league_display_name,
              races: row.player_races
            });
          }
        }
      }

      return jsonResponse({
        matchdays: Array.from(matchdays.values())
      }, 200, request);

    } catch (error) {
      console.error("Admin matchday query failed:", error);

      return jsonResponse({
        error: "Could not load matchday details."
      }, 500, request);
    }
  }


  // =========================================
  // ADMIN UPDATE MATCHDAY DATES
  // =========================================

  const matchdayUpdateMatch = url.pathname.match(
    /^\/api\/league\/admin\/matchdays\/(\d+)$/
  );

  if (
    matchdayUpdateMatch &&
    request.method === "PUT"
  ) {
    const origin = request.headers.get("Origin");

    if (!origin || !ALLOWED_ORIGINS.includes(origin)) {
      return jsonResponse({
        error: "Origin not allowed."
      }, 403, request);
    }

    const token = getCookie(request, "league_session");
    const authenticated = await verifySession(token, env);

    if (!authenticated) {
      return jsonResponse({
        error: "Admin authentication required."
      }, 401, request);
    }

    const matchdayId = Number(matchdayUpdateMatch[1]);

    let body;

    try {
      body = await request.json();
    } catch {
      return jsonResponse({
        error: "Invalid JSON body."
      }, 400, request);
    }

    const startsAt = new Date(body.startsAt);
    const endsAt = new Date(body.endsAt);

    if (
      !body.startsAt ||
      !body.endsAt ||
      Number.isNaN(startsAt.getTime()) ||
      Number.isNaN(endsAt.getTime()) ||
      endsAt <= startsAt
    ) {
      return jsonResponse({
        error: "Please provide valid dates. The end must be after the start."
      }, 400, request);
    }

    const startISO = startsAt.toISOString();
    const endISO = endsAt.toISOString();
    const now = new Date().toISOString();

    let status = "scheduled";

    if (endISO <= now) {
      status = "completed";
    } else if (startISO <= now) {
      status = "active";
    }

    try {
      const result = await env.LEAGUE_DB.prepare(`
        UPDATE matchdays
        SET starts_at = ?,
            ends_at = ?,
            status = ?
        WHERE id = ?
      `).bind(
        startISO,
        endISO,
        status,
        matchdayId
      ).run();

      if (!result.meta.changes) {
        return jsonResponse({
          error: "Matchday not found."
        }, 404, request);
      }

      await env.LEAGUE_DB.prepare(`
        UPDATE fixtures
        SET status = ?
        WHERE matchday_id = ?
      `).bind(status, matchdayId).run();

      return jsonResponse({
        success: true,
        status,
        startsAt: startISO,
        endsAt: endISO
      }, 200, request);

    } catch (error) {
      console.error("Could not update matchday dates:", error);

      return jsonResponse({
        error: "Could not save matchday dates."
      }, 500, request);
    }
  }


  // =========================================
  // PUBLIC SCHEDULE
  // =========================================

  if (
    url.pathname === "/api/league/schedule" &&
    request.method === "GET"
  ) {
    try {
      const result = await env.LEAGUE_DB.prepare(`
        SELECT
          matchdays.id AS matchday_id,
          matchdays.matchday_number,
          matchdays.starts_at,
          matchdays.ends_at,
          matchdays.status AS matchday_status,

          fixtures.id AS fixture_id,
          fixtures.home_races,
          fixtures.away_races,
          fixtures.status AS fixture_status,
          fixtures.result_status,

          home.id AS home_id,
          home.name AS home_name,
          away.id AS away_id,
          away.name AS away_name,

          players.id AS player_id,
          players.team_id,
          players.league_display_name

        FROM matchdays
        LEFT JOIN fixtures
          ON fixtures.matchday_id = matchdays.id
        LEFT JOIN teams AS home
          ON home.id = fixtures.home_team_id
        LEFT JOIN teams AS away
          ON away.id = fixtures.away_team_id
        LEFT JOIN players
          ON players.team_id IN (home.id, away.id)

        ORDER BY
          matchdays.matchday_number,
          fixtures.id,
          players.team_id,
          players.id
      `).all();

      const matchdays = new Map();

      for (const row of result.results) {
        if (!matchdays.has(row.matchday_id)) {
          matchdays.set(row.matchday_id, {
            id: row.matchday_id,
            number: row.matchday_number,
            startsAt: row.starts_at,
            endsAt: row.ends_at,
            status: row.matchday_status,
            fixtures: []
          });
        }

        if (row.fixture_id === null) continue;

        const matchday = matchdays.get(row.matchday_id);

        let fixture = matchday.fixtures.find(
          item => item.id === row.fixture_id
        );

        if (!fixture) {
          fixture = {
            id: row.fixture_id,
            homeRaces: row.home_races,
            awayRaces: row.away_races,
            status: row.fixture_status,
            resultStatus: row.result_status,
            home: {
              id: row.home_id,
              name: row.home_name,
              players: []
            },
            away: {
              id: row.away_id,
              name: row.away_name,
              players: []
            }
          };

          matchday.fixtures.push(fixture);
        }

        if (row.player_id !== null) {
          const team = row.team_id === row.home_id
            ? fixture.home
            : fixture.away;

          if (!team.players.some(player => player.id === row.player_id)) {
            team.players.push({
              id: row.player_id,
              leagueName: row.league_display_name
            });
          }
        }
      }

      return jsonResponse({
        matchdays: Array.from(matchdays.values())
      }, 200, request);

    } catch (error) {
      console.error("Schedule query failed:", error);

      return jsonResponse({
        error: "Could not load the League schedule."
      }, 500, request);
    }
  }

  // =========================================
  // PROTECTED SCHEDULE GENERATOR
  // =========================================

  if (
    url.pathname === "/api/league/admin/schedule/generate" &&
    request.method === "POST"
  ) {
    const origin = request.headers.get("Origin");

    if (!origin || !ALLOWED_ORIGINS.includes(origin)) {
      return jsonResponse({
        error: "Origin not allowed."
      }, 403, request);
    }

    const token = getCookie(request, "league_session");
    const authenticated = await verifySession(token, env);

    if (!authenticated) {
      return jsonResponse({
        error: "Admin authentication required."
      }, 401, request);
    }

    let body;

    try {
      body = await request.json();
    } catch {
      return jsonResponse({
        error: "Invalid JSON request."
      }, 400, request);
    }

    if (
      typeof body.startDate !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(body.startDate)
    ) {
      return jsonResponse({
        error: "Choose a valid first matchday date."
      }, 400, request);
    }

    const startTime = Date.parse(`${body.startDate}T00:00:00.000Z`);

    if (
      !Number.isFinite(startTime) ||
      new Date(startTime).toISOString().slice(0, 10) !== body.startDate
    ) {
      return jsonResponse({
        error: "The first matchday date is invalid."
      }, 400, request);
    }

    const durationDays = Number(body.durationDays);

    if (
      !Number.isInteger(durationDays) ||
      durationDays < 1 ||
      durationDays > 30
    ) {
      return jsonResponse({
        error: "Matchday duration must be between 1 and 30 days."
      }, 400, request);
    }

    try {
      const existing = await env.LEAGUE_DB
        .prepare("SELECT COUNT(*) AS total FROM matchdays")
        .first();

      if (existing.total > 0) {
        return jsonResponse({
          error: "A schedule already exists. It cannot be generated again."
        }, 409, request);
      }

      const teamResult = await env.LEAGUE_DB.prepare(`
        SELECT
          teams.id,
          COUNT(players.id) AS player_count
        FROM teams
        LEFT JOIN players ON players.team_id = teams.id
        GROUP BY teams.id
        ORDER BY teams.id
      `).all();

      const teams = teamResult.results;

      if (teams.length !== 20) {
        return jsonResponse({
          error: `You need exactly 20 registered teams. Currently there are ${teams.length}.`
        }, 400, request);
      }

      const incomplete = teams.find(team => team.player_count !== 2);

      if (incomplete) {
        return jsonResponse({
          error: "Every team must have exactly two registered players."
        }, 400, request);
      }

      const teamIds = teams.map(team => team.id);
      const rounds = generateRoundRobin(teamIds);

      // Create the 19 matchdays.
      const matchdayStatements = rounds.map((round, index) => {
        const startsAt = new Date(
          startTime + index * durationDays * 86400000
        );

        const endsAt = new Date(
          startTime + (index + 1) * durationDays * 86400000
        );

        return env.LEAGUE_DB.prepare(`
          INSERT INTO matchdays (
            matchday_number,
            starts_at,
            ends_at,
            status
          )
          VALUES (?, ?, ?, 'scheduled')
        `).bind(
          index + 1,
          startsAt.toISOString(),
          endsAt.toISOString()
        );
      });

      await env.LEAGUE_DB.batch(matchdayStatements);

      // Retrieve the newly created matchday IDs.
      const matchdayResult = await env.LEAGUE_DB.prepare(`
        SELECT id, matchday_number
        FROM matchdays
        ORDER BY matchday_number
      `).all();

      const matchdayIds = new Map(
        matchdayResult.results.map(row => [
          row.matchday_number,
          row.id
        ])
      );

      // Create 10 fixtures for each matchday.
      const fixtureStatements = [];

      rounds.forEach((round, index) => {
        const matchdayId = matchdayIds.get(index + 1);

        round.forEach(fixture => {
          fixtureStatements.push(
            env.LEAGUE_DB.prepare(`
              INSERT INTO fixtures (
                matchday_id,
                home_team_id,
                away_team_id,
                status
              )
              VALUES (?, ?, ?, 'scheduled')
            `).bind(
              matchdayId,
              fixture.homeTeamId,
              fixture.awayTeamId
            )
          );
        });
      });

      await env.LEAGUE_DB.batch(fixtureStatements);

      return jsonResponse({
        ok: true,
        message: "League schedule generated successfully.",
        matchdays: 19,
        fixtures: 190
      }, 201, request);

    } catch (error) {
      console.error("Schedule generation failed:", error);

      // Remove any partially created schedule.
      try {
        await env.LEAGUE_DB
          .prepare("DELETE FROM matchdays")
          .run();
      } catch (cleanupError) {
        console.error("Schedule cleanup failed:", cleanupError);
      }

      return jsonResponse({
        error: "Could not generate the schedule. Check the Worker logs."
      }, 500, request);
    }
  }
  return null;
}



// Activate matchdays, track races, and complete fixtures.
export async function runLeagueAutomation(env, scheduledTime = Date.now()) {
  const now = new Date(scheduledTime).toISOString();

  const completed = await env.LEAGUE_DB.prepare(`
    UPDATE matchdays
    SET status = 'completed'
    WHERE ends_at <= ?
      AND status != 'completed'
  `).bind(now).run();

  const active = await env.LEAGUE_DB.prepare(`
    UPDATE matchdays
    SET status = 'active'
    WHERE starts_at <= ?
      AND ends_at > ?
      AND status = 'scheduled'
  `).bind(now, now).run();

  await env.LEAGUE_DB.prepare(`
    UPDATE fixtures
    SET status = (
      SELECT matchdays.status
      FROM matchdays
      WHERE matchdays.id = fixtures.matchday_id
    )
    WHERE matchday_id IN (
      SELECT id FROM matchdays
      WHERE status IN ('active', 'completed')
    )
    AND status != (
      SELECT matchdays.status
      FROM matchdays
      WHERE matchdays.id = fixtures.matchday_id
    )
  `).run();

  const activeMatchdays = await env.LEAGUE_DB.prepare(`
    SELECT id FROM matchdays WHERE status = 'active'
  `).all();

  const leagueSettings = await env.LEAGUE_DB.prepare(`
    SELECT race_monitoring_enabled
    FROM league_settings
    WHERE id = 1
  `).first();

  const raceMonitoringEnabled =
    Boolean(leagueSettings?.race_monitoring_enabled);

  let trackedPlayers = 0;
  let addedRaces = 0;

  if (
    raceMonitoringEnabled &&
    activeMatchdays.results.length &&
    env.KLAVIA_API_TOKEN
  ) {
    try {
      const response = await fetch(
        "https://klavia.io/api/v1/leaderboards/races?tp=season",
        {
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${env.KLAVIA_API_TOKEN}`
          }
        }
      );

      if (!response.ok) {
        throw new Error(`Klavia API returned HTTP ${response.status}`);
      }

      const payload = await response.json();
      const racers = payload?.data?.topRacers;

      if (!Array.isArray(racers)) {
        throw new Error("Unexpected Klavia leaderboard response");
      }

      const currentCounts = new Map();

      for (const racer of racers) {
        const username = String(racer.userName ?? "").trim().toLowerCase();
        const count = Number(racer.races);

        if (username && Number.isFinite(count) && count >= 0) {
          currentCounts.set(username, Math.floor(count));
        }
      }

      const fixtureRows = await env.LEAGUE_DB.prepare(`
        SELECT
          f.id AS fixture_id,
          f.matchday_id,
          f.home_team_id,
          f.away_team_id,
          p.id AS player_id,
          p.klavia_username
        FROM fixtures f
        JOIN matchdays m ON m.id = f.matchday_id
        JOIN players p
          ON p.team_id IN (f.home_team_id, f.away_team_id)
        WHERE m.status = 'active'
      `).all();

      const snapshotWrites = [];
      const raceWrites = [];
      const fixtureIds = new Set();

      for (const row of fixtureRows.results) {
        fixtureIds.add(row.fixture_id);

        // Don't interpret a missing leaderboard entry as zero races.
        const username = String(row.klavia_username ?? "").trim().toLowerCase();

        if (!currentCounts.has(username)) continue;

        const current = currentCounts.get(username);

        const previous = await env.LEAGUE_DB.prepare(`
          SELECT last_races
          FROM race_snapshots
          WHERE matchday_id = ? AND player_id = ?
        `).bind(row.matchday_id, row.player_id).first();

        // First observation establishes the baseline for this matchday.
        if (!previous) {
          snapshotWrites.push(
            env.LEAGUE_DB.prepare(`
              INSERT OR IGNORE INTO race_snapshots
                (matchday_id, player_id, last_races)
              VALUES (?, ?, ?)
            `).bind(row.matchday_id, row.player_id, current)
          );
          continue;
        }

        const last = Number(previous.last_races);
        // A lower count means the season counter reset.
        const delta = current >= last ? current - last : current;

        snapshotWrites.push(
          env.LEAGUE_DB.prepare(`
            UPDATE race_snapshots
            SET last_races = ?, updated_at = CURRENT_TIMESTAMP
            WHERE matchday_id = ? AND player_id = ?
          `).bind(current, row.matchday_id, row.player_id)
        );

        if (delta > 0) {
          raceWrites.push(
            env.LEAGUE_DB.prepare(`
              INSERT INTO race_totals (fixture_id, player_id, races)
              VALUES (?, ?, ?)
              ON CONFLICT(fixture_id, player_id)
              DO UPDATE SET
                races = race_totals.races + excluded.races,
                updated_at = CURRENT_TIMESTAMP
            `).bind(row.fixture_id, row.player_id, delta)
          );

          addedRaces += delta;
        }

        trackedPlayers++;
      }

      // Save snapshots and race increments atomically.
      const trackingWrites = [...snapshotWrites, ...raceWrites];

      if (trackingWrites.length) {
        await env.LEAGUE_DB.batch(trackingWrites);
      }

      // Recalculate fixture scores from saved player totals.
      if (fixtureIds.size) {
        const scoreWrites = [...fixtureIds].map(fixtureId =>
          env.LEAGUE_DB.prepare(`
            UPDATE fixtures
            SET
              home_races = COALESCE((
                SELECT SUM(rt.races)
                FROM race_totals rt
                JOIN players p ON p.id = rt.player_id
                WHERE rt.fixture_id = fixtures.id
                  AND p.team_id = fixtures.home_team_id
              ), 0),
              away_races = COALESCE((
                SELECT SUM(rt.races)
                FROM race_totals rt
                JOIN players p ON p.id = rt.player_id
                WHERE rt.fixture_id = fixtures.id
                  AND p.team_id = fixtures.away_team_id
              ), 0)
            WHERE id = ?
              AND result_locked = 0
          `).bind(fixtureId)
        );

        await env.LEAGUE_DB.batch(scoreWrites);
      }
    } catch (error) {
      console.error("League race tracking failed; scores were not reset:", error);
    }
  }

  console.log("League automation completed", {
    time: now,
    activated: active.meta?.changes ?? 0,
    completed: completed.meta?.changes ?? 0,
    trackedPlayers,
    addedRaces
  });
}
