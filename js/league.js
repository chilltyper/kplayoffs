
document.addEventListener("DOMContentLoaded", () => {
    // =========================================
    // API CONFIGURATION
    // =========================================

    const LEAGUE_API = "https://api-worker.klaviaplayoffs.workers.dev";

    async function apiRequest(path, options = {}) {
        const response = await fetch(`${LEAGUE_API}${path}`, {
            ...options,
            credentials: "include",
            headers: {
                ...(options.headers || {})
            }
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
            throw new Error(data.error || "Request failed.");
        }

        return data;
    }

    // =========================================
    // PUBLIC LEAGUE STANDINGS
    // =========================================

    const leagueTableBody = document.getElementById(
        "league-table-body"
    );

    async function loadLeagueTeams(schedule = null) {
        if (!leagueTableBody) return;

        try {
            const teamRequest = apiRequest("/api/league/teams");

            const scheduleRequest = schedule
                ? Promise.resolve({ matchdays: schedule })
                : apiRequest("/api/league/schedule");

            const settingsRequest = apiRequest("/api/league/settings");

            const [teamData, scheduleData, settingsData] = await Promise.all([
                teamRequest,
                scheduleRequest,
                settingsRequest
            ]);

            const settings = settingsData.settings || {
                winPoints: 3,
                drawPoints: 1,
                lossPoints: 0,
                tiebreakers: [
                    "race_difference",
                    "races_for",
                    "team_name"
                ]
            };

            const teams = teamData.teams || [];
            const matchdays = scheduleData.matchdays || [];

            leagueTableBody.replaceChildren();

            if (teams.length === 0) {
                const row = document.createElement("tr");
                const cell = document.createElement("td");

                cell.colSpan = 10;
                cell.className = "empty-state";
                cell.textContent = "No teams have been added yet.";

                row.appendChild(cell);
                leagueTableBody.appendChild(row);
                return;
            }

            const standings = teams.map(team => ({
                ...team,
                played: 0,
                wins: 0,
                draws: 0,
                losses: 0,
                racesFor: 0,
                racesAgainst: 0,
                raceDifference: 0,
                points: 0
            }));

            const standingsById = new Map(
                standings.map(team => [String(team.id), team])
            );

            for (const matchday of matchdays) {
                for (const fixture of matchday.fixtures || []) {
                    if (fixture.resultStatus !== "confirmed") continue;

                    const home = standingsById.get(String(fixture.home.id));
                    const away = standingsById.get(String(fixture.away.id));

                    if (!home || !away) continue;

                    const homeRaces = Number(fixture.homeRaces) || 0;
                    const awayRaces = Number(fixture.awayRaces) || 0;

                    home.played++;
                    away.played++;

                    home.racesFor += homeRaces;
                    home.racesAgainst += awayRaces;

                    away.racesFor += awayRaces;
                    away.racesAgainst += homeRaces;

                    if (homeRaces > awayRaces) {
                        home.wins++;
                        home.points += settings.winPoints;
                        away.losses++;
                        away.points += settings.lossPoints;
                    } else if (awayRaces > homeRaces) {
                        away.wins++;
                        away.points += settings.winPoints;
                        home.losses++;
                        home.points += settings.lossPoints;
                    } else {
                        home.draws++;
                        away.draws++;
                        home.points += settings.drawPoints;
                        away.points += settings.drawPoints;
                    }
                }
            }

            standings.forEach(team => {
                team.raceDifference = team.racesFor - team.racesAgainst;
            });

            standings.sort((a, b) => {
                const pointsDifference = b.points - a.points;

                if (pointsDifference !== 0) {
                    return pointsDifference;
                }

                for (const tiebreaker of settings.tiebreakers) {
                    let difference = 0;

                    if (tiebreaker === "race_difference") {
                        difference = b.raceDifference - a.raceDifference;
                    } else if (tiebreaker === "races_for") {
                        difference = b.racesFor - a.racesFor;
                    } else if (tiebreaker === "team_name") {
                        difference = a.name.localeCompare(b.name);
                    }

                    if (difference !== 0) {
                        return difference;
                    }
                }

                return a.name.localeCompare(b.name);
            });

            const statClasses = [
                "played", "wins", "draws", "losses",
                "races-for", "races-against", "race-difference", "points"
            ];

            standings.forEach((team, index) => {
                const row = document.createElement("tr");

                const rankCell = document.createElement("td");
                rankCell.textContent = index + 1;
                rankCell.className = "standings-position";

                if (index === 0) rankCell.classList.add("first-place");

                row.appendChild(rankCell);

                const teamCell = document.createElement("td");
                teamCell.className = "standings-team";

                const teamName = document.createElement("strong");
                teamName.textContent = team.name;

                const duoNames = document.createElement("span");
                duoNames.className = "team-duo";
                duoNames.textContent = (team.players || [])
                    .map(player => player.leagueName)
                    .filter(Boolean)
                    .join(" + ");

                teamCell.append(teamName, duoNames);
                row.appendChild(teamCell);

                const stats = [
                    team.played,
                    team.wins,
                    team.draws,
                    team.losses,
                    team.racesFor,
                    team.racesAgainst,
                    team.raceDifference,
                    team.points
                ];

                stats.forEach((value, statIndex) => {
                    const cell = document.createElement("td");
                    cell.textContent = value;
                    cell.className = `standings-stat ${statClasses[statIndex]}`;

                    if (statClasses[statIndex] === "race-difference") {
                        cell.classList.add(
                            value > 0 ? "positive-difference" :
                            value < 0 ? "negative-difference" :
                            "zero-difference"
                        );
                    }

                    row.appendChild(cell);
                });

                leagueTableBody.appendChild(row);
            });

        } catch (error) {
            console.error("Could not load League standings:", error);

            leagueTableBody.innerHTML = `
                <tr>
                    <td colspan="10" class="empty-state">
                        Could not load League standings.
                    </td>
                </tr>
            `;
        }
    }

    // =========================================
    // ADMIN PANEL ELEMENTS
    // =========================================

    const adminOpen = document.getElementById("admin-open");
    const adminClose = document.getElementById("admin-close");
    const adminOverlay = document.getElementById("admin-overlay");

    const adminLoginForm = document.getElementById("admin-login-form");
    const adminLoginError = document.getElementById("admin-login-error");
    const adminPassword = document.getElementById("admin-password");

    const adminDashboard = document.getElementById("admin-dashboard");
    const adminLoginPanel = adminLoginForm?.closest(".admin-login");

    // =========================================
    // ADMIN NAVIGATION
    // =========================================

    const adminTabs = document.querySelectorAll("[data-admin-tab]");
    const adminSections = document.querySelectorAll(".admin-section");

    function switchAdminTab(tabName) {
        adminSections.forEach(section => {
            section.hidden = true;
        });

        adminTabs.forEach(tab => {
            tab.classList.remove("active");
            tab.setAttribute("aria-selected", "false");
        });

        const selectedSection = document.getElementById(
            `admin-${tabName}`
        );

        if (selectedSection) selectedSection.hidden = false;

        const selectedTab = document.querySelector(
            `[data-admin-tab="${tabName}"]`
        );

        if (selectedTab) {
            selectedTab.classList.add("active");
            selectedTab.setAttribute("aria-selected", "true");
        }
    }

    adminTabs.forEach(tab => {
        tab.addEventListener("click", () => {
            const tabName = tab.dataset.adminTab;

            switchAdminTab(tabName);

            if (tabName === "schedule") {
                loadAdminSchedule();
            }
            if (tabName === "matchdays") {
                loadAdminMatchdays();
            }
            if (tabName === "settings") {
                loadAdminSettings();
            }
        });
    });

        // =========================================
    // LEAGUE SETTINGS
    // =========================================

    const settingsForm = document.getElementById("league-settings-form");
    const settingsStatus = document.getElementById("settings-save-status");
    const settingsSaveButton = document.getElementById("save-league-settings");

    const seasonNameInput = document.getElementById("setting-season-name");
    const raceMonitoringInput = document.getElementById("setting-race-monitoring");

    const winPointsInput = document.getElementById("setting-win-points");
    const drawPointsInput = document.getElementById("setting-draw-points");
    const lossPointsInput = document.getElementById("setting-loss-points");

    const tiebreakerSelects = [
        document.getElementById("setting-tiebreaker-1"),
        document.getElementById("setting-tiebreaker-2"),
        document.getElementById("setting-tiebreaker-3")
    ];

    function updateTiebreakerOptions() {
        tiebreakerSelects.forEach((select, index) => {
            if (!select) return;

            const selectedElsewhere = tiebreakerSelects
                .filter((other, otherIndex) =>
                    other && otherIndex !== index
                )
                .map(other => other.value);

            Array.from(select.options).forEach(option => {
                option.disabled =
                    selectedElsewhere.includes(option.value);
            });
        });
    }

    tiebreakerSelects.forEach(select => {
        select?.addEventListener("change", updateTiebreakerOptions);
    });

    async function loadAdminSettings() {
        if (!settingsForm) return;

        if (settingsStatus) {
            settingsStatus.textContent = "Loading settings...";
        }

        try {
            const data = await apiRequest("/api/league/admin/settings");
            const settings = data.settings;

            if (!settings) {
                throw new Error("Settings could not be loaded.");
            }

            seasonNameInput.value = settings.seasonName;
            raceMonitoringInput.checked = settings.raceMonitoringEnabled;

            winPointsInput.value = settings.winPoints;
            drawPointsInput.value = settings.drawPoints;
            lossPointsInput.value = settings.lossPoints;

            settings.tiebreakers.forEach((value, index) => {
                if (tiebreakerSelects[index]) {
                    tiebreakerSelects[index].value = value;
                }
            });

            updateTiebreakerOptions();

            if (settingsStatus) {
                settingsStatus.textContent = "";
            }
        } catch (error) {
            if (settingsStatus) {
                settingsStatus.textContent = error.message;
            }
        }
    }

    if (settingsForm) {
        settingsForm.addEventListener("submit", async event => {
            event.preventDefault();

            if (settingsSaveButton) {
                settingsSaveButton.disabled = true;
            }

            if (settingsStatus) {
                settingsStatus.textContent = "Saving...";
            }

            const settings = {
                seasonName: seasonNameInput.value.trim(),
                raceMonitoringEnabled: raceMonitoringInput.checked,
                winPoints: Number(winPointsInput.value),
                drawPoints: Number(drawPointsInput.value),
                lossPoints: Number(lossPointsInput.value),
                tiebreakers: tiebreakerSelects.map(select => select.value)
            };

            try {
                await apiRequest("/api/league/admin/settings", {
                    method: "PUT",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify(settings)
                });

                if (settingsStatus) {
                    settingsStatus.textContent = "Settings saved successfully.";
                }
            } catch (error) {
                if (settingsStatus) {
                    settingsStatus.textContent = error.message;
                }
            } finally {
                if (settingsSaveButton) {
                    settingsSaveButton.disabled = false;
                }
            }
        });
    }

    // =========================================
    // TEAM MANAGEMENT ELEMENTS
    // =========================================

    const teamForm = document.getElementById("team-form");
    const teamFormTitle = document.getElementById("team-form-title");
    const teamIdInput = document.getElementById("team-id");
    const teamNameInput = document.getElementById("team-name");

    const addTeamButton = document.getElementById("add-team");
    const cancelTeamButton = document.getElementById("cancel-team");
    const adminTeamList = document.getElementById("admin-team-list");

    const teamCount = document.getElementById("team-count");
    const adminTeamCount = document.getElementById("admin-team-count");
    const adminPlayerCount = document.getElementById("admin-player-count");


    // =========================================
    // SCHEDULE MANAGEMENT
    // =========================================

    const adminScheduleList = document.getElementById(
        "admin-schedule-list"
    );

    const adminMatchdayList = document.getElementById(
        "admin-matchday-list"
    );

    const adminMatchdayCount = document.getElementById(
        "admin-matchday-count"
    );

    const adminCompletedCount = document.getElementById(
        "admin-completed-count"
    );

    const featuredTitle = document.getElementById(
        "featured-matchday-title"
    );

    const featuredDate = document.getElementById(
        "featured-matchday-date"
    );

    const featuredStatus = document.getElementById(
        "featured-matchday-status"
    );

    const featuredFixtures = document.getElementById(
        "featured-matchday-fixtures"
    );

    const publicMatchdayList = document.getElementById(
        "matchday-results-list"
    );

    let currentSchedule = [];

    function formatMatchdayDate(value) {
        return new Date(value).toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
            year: "numeric",
            timeZone: "UTC"
        });
    }

    function formatMatchdayRange(matchday) {
        const start = formatMatchdayDate(matchday.startsAt);

        // endsAt is exclusive, so subtract one millisecond
        // to show the final calendar day of the matchday.
        const finalDay = new Date(
            new Date(matchday.endsAt).getTime() - 1
        ).toISOString();

        const end = formatMatchdayDate(finalDay);

        return start === end ? start : `${start} – ${end}`;
    }

    function createFixtureElement(fixture) {
        const element = document.createElement("div");
        element.className = "matchday-fixture";

        const home = document.createElement("div");
        home.className = "matchday-team";

        const homeName = document.createElement("strong");
        homeName.textContent = fixture.home.name;

        const homePlayers = document.createElement("span");
        homePlayers.textContent = fixture.home.players
            .map(player => player.leagueName)
            .join(" + ");

        home.append(homeName, homePlayers);

        const score = document.createElement("div");
        score.className = "matchday-score";
        score.textContent =
            `${fixture.homeRaces} – ${fixture.awayRaces}`;

        const away = document.createElement("div");
        away.className = "matchday-team";

        const awayName = document.createElement("strong");
        awayName.textContent = fixture.away.name;

        const awayPlayers = document.createElement("span");
        awayPlayers.textContent = fixture.away.players
            .map(player => player.leagueName)
            .join(" + ");

        away.append(awayName, awayPlayers);

        element.append(home, score, away);

        return element;
    }

    function renderPublicSchedule() {
        if (!currentSchedule.length) {
            if (featuredTitle) {
                featuredTitle.textContent = "No matchdays scheduled";
            }

            if (featuredDate) {
                featuredDate.textContent = "The League schedule has not been created yet.";
            }

            if (featuredFixtures) {
                featuredFixtures.textContent =
                    "Upcoming fixtures will appear here.";
            }

            if (publicMatchdayList) {
                publicMatchdayList.textContent =
                    "No matchday results yet.";
            }

            return;
        }

        const featured =
            currentSchedule.find(day => day.status !== "completed") ||
            currentSchedule[currentSchedule.length - 1];

        if (featuredTitle) {
            featuredTitle.textContent = `Matchday ${featured.number}`;
        }

        if (featuredDate) {
            featuredDate.textContent = formatMatchdayRange(featured);
        }

        if (featuredStatus) {
            featuredStatus.textContent = featured.status;
        }

        if (featuredFixtures) {
            featuredFixtures.replaceChildren();

            featured.fixtures.forEach(fixture => {
                featuredFixtures.appendChild(
                    createFixtureElement(fixture)
                );
            });
        }

        if (publicMatchdayList) {
            publicMatchdayList.replaceChildren();

            currentSchedule.forEach(matchday => {
                const details = document.createElement("details");
                details.className = "matchday-result-card";

                const summary = document.createElement("summary");
                summary.textContent =
                    `Matchday ${matchday.number} · ${formatMatchdayRange(matchday)}`;

                const fixtures = document.createElement("div");
                fixtures.className = "matchday-fixtures";

                matchday.fixtures.forEach(fixture => {
                    fixtures.appendChild(
                        createFixtureElement(fixture)
                    );
                });

                details.append(summary, fixtures);
                publicMatchdayList.appendChild(details);
            });
        }
    }

    async function loadPublicSchedule() {
        try {
            const data = await apiRequest("/api/league/schedule");

            currentSchedule = data.matchdays || [];

            renderPublicSchedule();
            await loadLeagueTeams(currentSchedule);

            if (adminMatchdayCount) {
                adminMatchdayCount.textContent = currentSchedule.length;
            }

            if (adminCompletedCount) {
                adminCompletedCount.textContent =
                    currentSchedule.filter(
                        day => day.status === "completed"
                    ).length;
            }

        } catch (error) {
            console.error("Could not load public schedule:", error);
        }
    }

    function createScheduleGenerator() {
        adminScheduleList.replaceChildren();

        const description = document.createElement("p");
        description.textContent =
            "You need 20 teams with two registered players each. Choose when the first matchday begins and how long each matchday lasts.";

        const form = document.createElement("form");
        form.className = "schedule-generator";

        form.innerHTML = `
            <div class="form-group">
                <label for="schedule-start-date">
                    First Matchday Start Date
                </label>
                <input
                    type="date"
                    id="schedule-start-date"
                    required
                >
            </div>

            <div class="form-group">
                <label for="schedule-duration">
                    Matchday Duration
                </label>
                <select id="schedule-duration" required>
                    <option value="1">1 day</option>
                    <option value="2">2 days</option>
                    <option value="3">3 days</option>
                    <option value="5">5 days</option>
                    <option value="7" selected>7 days</option>
                    <option value="10">10 days</option>
                    <option value="14">14 days</option>
                </select>
            </div>

            <p class="schedule-generator-summary">
                19 matchdays · 10 fixtures per matchday ·
                190 total fixtures
            </p>

            <button type="submit" id="generate-schedule">
                Generate League Schedule
            </button>

            <p id="schedule-generator-error" class="admin-error" hidden></p>
        `;

        form.addEventListener("submit", async event => {
            event.preventDefault();

            const startDate = form.querySelector(
                "#schedule-start-date"
            ).value;

            const durationDays = Number(
                form.querySelector("#schedule-duration").value
            );

            const button = form.querySelector(
                "#generate-schedule"
            );

            const errorElement = form.querySelector(
                "#schedule-generator-error"
            );

            errorElement.hidden = true;

            if (!confirm(
                "Generate all 19 matchdays and 190 fixtures? This cannot be undone through the admin panel."
            )) {
                return;
            }

            button.disabled = true;
            button.textContent = "Generating...";

            try {
                await apiRequest(
                    "/api/league/admin/schedule/generate",
                    {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify({
                            startDate,
                            durationDays
                        })
                    }
                );

                await loadAdminSchedule();
                await loadPublicSchedule();

                alert("The League schedule was generated successfully!");

            } catch (error) {
                errorElement.textContent = error.message;
                errorElement.hidden = false;

                button.disabled = false;
                button.textContent = "Generate League Schedule";
            }
        });

        adminScheduleList.append(description, form);
    }

        // =========================================
    // MATCHDAY MANAGEMENT
    // =========================================


    function toLocalDateTimeInput(value) {
        if (!value) return "";

        const date = new Date(value);

        if (Number.isNaN(date.getTime())) return "";

        const localDate = new Date(
            date.getTime() - date.getTimezoneOffset() * 60000
        );

        return localDate.toISOString().slice(0, 16);
    }


    function renderAdminMatchdays(matchdays) {
        if (!adminMatchdayList) return;

        adminMatchdayList.replaceChildren();

        if (!matchdays.length) {
            adminMatchdayList.textContent =
                "No matchdays have been generated yet.";
            return;
        }

        const summary = document.createElement("p");

        const fixtureCount = matchdays.reduce(
            (total, day) => total + day.fixtures.length,
            0
        );

        summary.textContent =
            `${matchdays.length} matchdays · ${fixtureCount} fixtures`;

        adminMatchdayList.appendChild(summary);

        matchdays.forEach(matchday => {
            const details = document.createElement("details");
            details.className = "admin-matchday-card";

            const heading = document.createElement("summary");
            heading.textContent =
                `Matchday ${matchday.number} · ${
                    formatMatchdayRange(matchday)
                }`;

            const status = document.createElement("p");
            status.className = "matchday-admin-status";
            status.textContent =
                `Status: ${matchday.status}`;

            details.append(heading, status);

            const dateEditor = document.createElement("div");
            dateEditor.className = "matchday-date-editor";

            const startLabel = document.createElement("label");
            startLabel.textContent = "Starts";
            const startInput = document.createElement("input");
            startInput.type = "datetime-local";
            startInput.value = toLocalDateTimeInput(
                matchday.startsAt
            );
            startLabel.appendChild(startInput);

            const endLabel = document.createElement("label");
            endLabel.textContent = "Ends";
            const endInput = document.createElement("input");
            endInput.type = "datetime-local";
            endInput.value = toLocalDateTimeInput(
                matchday.endsAt
            );
            endLabel.appendChild(endInput);

            const saveButton = document.createElement("button");
            saveButton.type = "button";
            saveButton.textContent = "Save Dates";

            const saveMessage = document.createElement("p");
            saveMessage.className = "matchday-date-message";

            saveButton.addEventListener("click", async () => {
                if (!startInput.value || !endInput.value) {
                    saveMessage.textContent =
                        "Please enter both dates.";
                    return;
                }

                const startDate = new Date(startInput.value);
                const endDate = new Date(endInput.value);

                if (
                    Number.isNaN(startDate.getTime()) ||
                    Number.isNaN(endDate.getTime()) ||
                    endDate <= startDate
                ) {
                    saveMessage.textContent =
                        "End date must be after start date.";
                    return;
                }

                saveButton.disabled = true;
                saveMessage.textContent = "Saving…";

                try {
                    await apiRequest(
                        `/api/league/admin/matchdays/${matchday.id}`,
                        {
                            method: "PUT",
                            headers: {
                                "Content-Type": "application/json"
                            },
                            body: JSON.stringify({
                                startsAt: startDate.toISOString(),
                                endsAt: endDate.toISOString()
                            })
                        }
                    );

                    saveMessage.textContent = "Dates saved!";
                    await loadAdminMatchdays();

                } catch (error) {
                    saveMessage.textContent = error.message;
                } finally {
                    saveButton.disabled = false;
                }
            });

            dateEditor.append(
                startLabel,
                endLabel,
                saveButton,
                saveMessage
            );

            details.appendChild(dateEditor);


            if (!matchday.fixtures.length) {
                const empty = document.createElement("p");
                empty.textContent = "No fixtures in this matchday.";
                details.appendChild(empty);
            }

            matchday.fixtures.forEach(fixture => {
                const card = document.createElement("div");
                card.className = "matchday-admin-fixture";

                const title = document.createElement("h4");
                title.textContent =
                    `${fixture.home.name} vs ${fixture.away.name}`;

                const score = document.createElement("p");
                score.className = "matchday-admin-score";
                score.textContent =
                    `${fixture.homeRaces} – ${fixture.awayRaces}`;

                const fixtureStatus = document.createElement("p");
                fixtureStatus.textContent =
                    `Fixture status: ${fixture.status}`;

                const resultStatus = document.createElement("p");
                resultStatus.textContent =
                    `Official result: ${fixture.resultStatus || "pending"}`;

                const scoreEditor = document.createElement("div");
                scoreEditor.className = "matchday-result-editor";

                const homeScoreLabel = document.createElement("label");
                homeScoreLabel.textContent = `${fixture.home.name} score`;
                const homeScoreInput = document.createElement("input");
                homeScoreInput.type = "number";
                homeScoreInput.min = "0";
                homeScoreInput.step = "1";
                homeScoreInput.value = String(fixture.homeRaces ?? 0);
                homeScoreLabel.appendChild(homeScoreInput);

                const awayScoreLabel = document.createElement("label");
                awayScoreLabel.textContent = `${fixture.away.name} score`;
                const awayScoreInput = document.createElement("input");
                awayScoreInput.type = "number";
                awayScoreInput.min = "0";
                awayScoreInput.step = "1";
                awayScoreInput.value = String(fixture.awayRaces ?? 0);
                awayScoreLabel.appendChild(awayScoreInput);

                const saveResultButton = document.createElement("button");
                saveResultButton.type = "button";
                saveResultButton.textContent = "Save & confirm result";

                const reopenResultButton = document.createElement("button");
                reopenResultButton.type = "button";
                reopenResultButton.textContent = "Reopen result";
                reopenResultButton.disabled =
                    fixture.resultStatus !== "confirmed";

                const resultMessage = document.createElement("p");
                resultMessage.setAttribute("aria-live", "polite");

                async function updateFixtureResult(confirmed) {
                    const homeRaces = Number(homeScoreInput.value);
                    const awayRaces = Number(awayScoreInput.value);

                    if (
                        !Number.isSafeInteger(homeRaces) || homeRaces < 0 ||
                        !Number.isSafeInteger(awayRaces) || awayRaces < 0
                    ) {
                        resultMessage.textContent =
                            "Enter valid non-negative whole-number scores.";
                        return;
                    }

                    saveResultButton.disabled = true;
                    reopenResultButton.disabled = true;
                    resultMessage.textContent = "Saving…";

                    try {
                        await apiRequest(
                            `/api/league/admin/fixtures/${fixture.id}/result`,
                            {
                                method: "PUT",
                                headers: {
                                    "Content-Type": "application/json"
                                },
                                body: JSON.stringify({
                                    homeRaces,
                                    awayRaces,
                                    confirmed
                                })
                            }
                        );

                        await loadAdminMatchdays();
                        await loadAdminSchedule();

                    } catch (error) {
                        resultMessage.textContent = error.message;
                        saveResultButton.disabled = false;
                        reopenResultButton.disabled =
                            fixture.resultStatus !== "confirmed";
                    }
                }

                saveResultButton.addEventListener("click", () => {
                    updateFixtureResult(true);
                });

                reopenResultButton.addEventListener("click", () => {
                    updateFixtureResult(false);
                });

                scoreEditor.append(
                    homeScoreLabel,
                    awayScoreLabel,
                    saveResultButton,
                    reopenResultButton,
                    resultMessage
                );

                card.append(
                    title,
                    score,
                    fixtureStatus,
                    resultStatus,
                    scoreEditor
                );

                [
                    ["Home", fixture.home],
                    ["Away", fixture.away]
                ].forEach(([side, team]) => {
                    const teamHeading = document.createElement("h5");
                    teamHeading.textContent = `${side} · ${team.name}`;
                    card.appendChild(teamHeading);

                    const list = document.createElement("ul");
                    list.className = "matchday-player-races";

                    team.players.forEach(player => {
                        const item = document.createElement("li");
                        item.textContent =
                            `${player.leagueName}: ${player.races} races`;
                        list.appendChild(item);
                    });

                    if (!team.players.length) {
                        const item = document.createElement("li");
                        item.textContent = "No registered players.";
                        list.appendChild(item);
                    }

                    card.appendChild(list);
                });

                details.appendChild(card);
            });

            adminMatchdayList.appendChild(details);
        });
    }

    async function loadAdminMatchdays() {
        if (!adminMatchdayList) return;

        adminMatchdayList.textContent = "Loading matchdays…";

        try {
            const data = await apiRequest(
                "/api/league/admin/matchdays"
            );

            renderAdminMatchdays(data.matchdays || []);

        } catch (error) {
            console.error("Could not load matchdays:", error);
            adminMatchdayList.textContent = error.message;
        }
    }

    function renderAdminSchedule() {
        adminScheduleList.replaceChildren();

        const heading = document.createElement("h4");
        heading.textContent = "League Schedule";

        const summary = document.createElement("p");
        summary.textContent =
            `${currentSchedule.length} matchdays · ${
                currentSchedule.reduce(
                    (total, day) => total + day.fixtures.length,
                    0
                )
            } fixtures`;

        adminScheduleList.append(heading, summary);

        currentSchedule.forEach(matchday => {
            const details = document.createElement("details");
            details.className = "admin-matchday-card";

            const title = document.createElement("summary");
            title.textContent =
                `Matchday ${matchday.number} · ${formatMatchdayRange(matchday)}`;

            const status = document.createElement("p");
            status.textContent =
                `Status: ${matchday.status}`;

            const fixtures = document.createElement("div");
            fixtures.className = "admin-matchday-fixtures";

            matchday.fixtures.forEach(fixture => {
                const item = document.createElement("p");

                item.textContent =
                    `${fixture.home.name} (${fixture.home.players.map(player => player.leagueName).join(" + ")}) vs ${fixture.away.name} (${fixture.away.players.map(player => player.leagueName).join(" + ")})`;

                fixtures.appendChild(item);
            });

            details.append(title, status, fixtures);
            adminScheduleList.appendChild(details);
        });
    }

    async function loadAdminSchedule() {
        if (!adminScheduleList) return;

        try {
            const data = await apiRequest("/api/league/schedule");

            currentSchedule = data.matchdays || [];

            if (adminMatchdayCount) {
                adminMatchdayCount.textContent = currentSchedule.length;
            }

            if (adminCompletedCount) {
                adminCompletedCount.textContent =
                    currentSchedule.filter(
                        day => day.status === "completed"
                    ).length;
            }

            if (currentSchedule.length === 0) {
                createScheduleGenerator();
            } else {
                renderAdminSchedule();
            }

            renderPublicSchedule();

        } catch (error) {
            console.error("Could not load admin schedule:", error);
            adminScheduleList.textContent = error.message;
        }
    }


    let currentTeams = [];

    // =========================================
    // KLAVIA TOP-40 BULK TEAM IMPORTER
    // =========================================

    const pullTop40Button = document.getElementById("pull-top-40");
    const bulkImportStatus = document.getElementById("bulk-import-status");
    const bulkImportRows = document.getElementById("bulk-import-rows");
    const bulkImportActions = document.getElementById("bulk-import-actions");
    const validateBulkImportButton = document.getElementById("validate-bulk-import");
    const submitBulkImportButton = document.getElementById("submit-bulk-import");

    let bulkImportValidated = false;

    function setBulkImportStatus(message) {
        if (bulkImportStatus) bulkImportStatus.textContent = message;
    }

    function invalidateBulkImport() {
        bulkImportValidated = false;
        if (submitBulkImportButton) submitBulkImportButton.disabled = true;
    }

    function createBulkImportInput(labelText, value, teamIndex, field, maxLength) {
        const label = document.createElement("label");
        label.textContent = labelText;

        const input = document.createElement("input");
        input.type = "text";
        input.value = value || "";
        input.maxLength = maxLength;
        input.dataset.teamIndex = String(teamIndex);
        input.dataset.field = field;
        input.autocomplete = "off";

        label.appendChild(input);
        return label;
    }

    function renderBulkImportTeams(teams) {
        if (!bulkImportRows) return;

        bulkImportRows.replaceChildren();

        teams.forEach((team, index) => {
            const card = document.createElement("div");
            card.className = "bulk-import-team";

            const heading = document.createElement("h5");
            heading.textContent = `Duo ${index + 1}`;
            card.appendChild(heading);

            const fields = document.createElement("div");
            fields.className = "bulk-import-fields";

            fields.appendChild(createBulkImportInput(
                "Team name", team.name, index, "name", 40
            ));

            fields.appendChild(createBulkImportInput(
                "Player 1 — Klavia username",
                team.players[0].username, index, "p1username", 100
            ));
            fields.appendChild(createBulkImportInput(
                "Player 1 — League display name",
                team.players[0].leagueName, index, "p1leagueName", 100
            ));

            fields.appendChild(createBulkImportInput(
                "Player 2 — Klavia username",
                team.players[1].username, index, "p2username", 100
            ));
            fields.appendChild(createBulkImportInput(
                "Player 2 — League display name",
                team.players[1].leagueName, index, "p2leagueName", 100
            ));

            card.appendChild(fields);
            bulkImportRows.appendChild(card);
        });
    }

    function collectBulkImportTeams() {
        const teams = Array.from({ length: 20 }, (_, index) => ({
            name: "",
            players: [
                { username: "", leagueName: "" },
                { username: "", leagueName: "" }
            ]
        }));

        if (!bulkImportRows) return teams;

        bulkImportRows.querySelectorAll("[data-field]").forEach(input => {
            const index = Number(input.dataset.teamIndex);
            const field = input.dataset.field;
            const value = input.value.trim();

            if (!teams[index]) return;

            if (field === "name") teams[index].name = value;
            if (field === "p1username") teams[index].players[0].username = value;
            if (field === "p1leagueName") teams[index].players[0].leagueName = value;
            if (field === "p2username") teams[index].players[1].username = value;
            if (field === "p2leagueName") teams[index].players[1].leagueName = value;
        });

        return teams;
    }

    function validateBulkImportTeams(teams) {
        if (teams.length !== 20) return "Exactly 20 teams are required.";
        if (currentTeams.length !== 0) {
            return "Bulk import requires an empty league. Existing teams have not been changed.";
        }

        const teamNames = new Set();
        const usernames = new Set();

        for (let i = 0; i < teams.length; i++) {
            const team = teams[i];
            const teamName = team.name.trim().toLowerCase();

            if (!team.name || team.name.length > 40) {
                return `Duo ${i + 1}: enter a team name (maximum 40 characters).`;
            }
            if (teamNames.has(teamName)) {
                return `Duo ${i + 1}: team name "${team.name}" is duplicated.`;
            }
            teamNames.add(teamName);

            for (let j = 0; j < 2; j++) {
                const player = team.players[j];
                const label = `Duo ${i + 1}, Player ${j + 1}`;

                if (!player.username || player.username.length > 100) {
                    return `${label}: enter a Klavia username (maximum 100 characters).`;
                }
                if (!player.leagueName || player.leagueName.length > 100) {
                    return `${label}: enter a League display name (maximum 100 characters).`;
                }

                const username = player.username.toLowerCase();
                if (usernames.has(username)) {
                    return `${label}: username "${player.username}" is used more than once.`;
                }
                usernames.add(username);
            }
        }

        return null;
    }

    if (pullTop40Button) {
        pullTop40Button.addEventListener("click", async () => {
            pullTop40Button.disabled = true;
            invalidateBulkImport();
            setBulkImportStatus("Loading the Klavia season races leaderboard...");

            try {
                if (currentTeams.length > 0) {
                    throw new Error("Bulk import requires an empty league. Existing teams have not been changed.");
                }

                const data = await apiRequest("/api/league/admin/import/top-players");
                if (!Array.isArray(data.players) || data.players.length !== 40) {
                    throw new Error("Klavia did not return exactly 40 players.");
                }

                const teams = [];
                for (let i = 0; i < 40; i += 2) {
                    const first = data.players[i];
                    const second = data.players[i + 1];

                    teams.push({
                        name: `Team ${teams.length + 1}`,
                        players: [
                            {
                                username: first.username || "",
                                leagueName: first.displayName || first.username || ""
                            },
                            {
                                username: second.username || "",
                                leagueName: second.displayName || second.username || ""
                            }
                        ]
                    });
                }

                renderBulkImportTeams(teams);
                if (bulkImportActions) bulkImportActions.hidden = false;

                setBulkImportStatus(
                    "Loaded the top 40. Edit team names, player pairings, and League display names, then validate."
                );
            } catch (error) {
                setBulkImportStatus(error.message);
            } finally {
                pullTop40Button.disabled = false;
            }
        });
    }

    if (bulkImportRows) {
        bulkImportRows.addEventListener("input", invalidateBulkImport);
    }

    if (validateBulkImportButton) {
        validateBulkImportButton.addEventListener("click", () => {
            const teams = collectBulkImportTeams();
            const error = validateBulkImportTeams(teams);

            if (error) {
                invalidateBulkImport();
                setBulkImportStatus(error);
                return;
            }

            bulkImportValidated = true;
            if (submitBulkImportButton) submitBulkImportButton.disabled = false;
            setBulkImportStatus("Validation passed: 20 teams and 40 unique players. Ready to import.");
        });
    }

    if (submitBulkImportButton) {
        submitBulkImportButton.addEventListener("click", async () => {
            if (!bulkImportValidated) return;

            const teams = collectBulkImportTeams();
            const error = validateBulkImportTeams(teams);

            if (error) {
                invalidateBulkImport();
                setBulkImportStatus(error);
                return;
            }

            submitBulkImportButton.disabled = true;
            validateBulkImportButton.disabled = true;
            setBulkImportStatus("Importing all 20 teams...");

            try {
                const result = await apiRequest("/api/league/admin/teams/bulk", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ teams })
                });

                bulkImportValidated = false;
                setBulkImportStatus(
                    `Success! Imported ${result.importedTeams} teams and ${result.importedPlayers} players.`
                );

                if (bulkImportRows) bulkImportRows.replaceChildren();
                if (bulkImportActions) bulkImportActions.hidden = true;
                if (validateBulkImportButton) validateBulkImportButton.disabled = false;
                if (pullTop40Button) pullTop40Button.disabled = true;

                await window.loadAdminTeams();
            } catch (error) {
                setBulkImportStatus(error.message);
                validateBulkImportButton.disabled = false;
            }
        });
    }


    function getPlayerFields(number) {
        return {
            username: document.getElementById(
                `player${number}-username`
            ),
            leagueName: document.getElementById(
                `player${number}-league-name`
            )
        };
    }


    function showTeamError(message) {
        let error = document.getElementById("admin-team-error");

        if (!error && teamForm) {
            error = document.createElement("p");
            error.id = "admin-team-error";
            error.className = "admin-error";
            teamForm.appendChild(error);
        }

        if (error) {
            error.textContent = message;
            error.hidden = false;
        }
    }

    function clearTeamError() {
        const error = document.getElementById("admin-team-error");

        if (error) {
            error.textContent = "";
            error.hidden = true;
        }
    }

    function resetTeamForm() {
        if (!teamForm) return;

        teamForm.reset();
        teamIdInput.value = "";
        teamForm.hidden = true;

        if (teamFormTitle) {
            teamFormTitle.textContent = "Add New Team";
        }

        clearTeamError();

        if (addTeamButton) {
            addTeamButton.hidden = false;
        }
    }

    function openNewTeamForm() {
        if (!teamForm) return;

        teamForm.reset();
        teamIdInput.value = "";
        teamForm.hidden = false;

        if (teamFormTitle) {
            teamFormTitle.textContent = "Add New Team";
        }

        clearTeamError();

        if (addTeamButton) {
            addTeamButton.hidden = true;
        }

        teamNameInput?.focus();
    }

    function openEditTeamForm(team) {
        if (!teamForm) return;

        teamForm.reset();
        clearTeamError();

        teamIdInput.value = team.id;
        teamNameInput.value = team.name;

        team.players.forEach((player, index) => {
            const fields = getPlayerFields(index + 1);

            fields.username.value = player.username || "";
            fields.leagueName.value = player.leagueName || "";
        });

        teamForm.hidden = false;

        if (teamFormTitle) {
            teamFormTitle.textContent = "Edit Team";
        }

        if (addTeamButton) {
            addTeamButton.hidden = true;
        }

        teamNameInput?.focus();
    }


    function getTeamFormData() {
        return {
            name: teamNameInput.value.trim(),
            players: [1, 2].map(number => {
                const fields = getPlayerFields(number);

                return {
                    username: fields.username.value.trim(),
                    leagueName: fields.leagueName.value.trim()
                };
            })
        };
    }


    // =========================================
    // TEAM MANAGEMENT ACTIONS
    // =========================================

    window.loadAdminTeams = async function() {
        if (!adminTeamList) return;

        adminTeamList.textContent = "Loading teams...";

        try {
            const data = await apiRequest("/api/league/teams");
            currentTeams = Array.isArray(data.teams) ? data.teams : [];

            adminTeamList.replaceChildren();

            if (currentTeams.length === 0) {
                const empty = document.createElement("div");
                empty.className = "empty-state";
                empty.textContent = "No teams have been registered yet.";
                adminTeamList.appendChild(empty);
            }

            currentTeams.forEach(team => {
                const card = document.createElement("div");
                card.className = "admin-team-card";

                const title = document.createElement("h4");
                title.textContent = team.name;
                card.appendChild(title);

                const players = document.createElement("p");
                players.textContent = (team.players || [])
                    .map(player =>
                        `${player.leagueName} (@${player.username})`
                    )
                    .join(" · ");
                card.appendChild(players);

                const editButton = document.createElement("button");
                editButton.type = "button";
                editButton.textContent = "Edit";
                editButton.addEventListener("click", () => {
                    openEditTeamForm(team);
                });
                card.appendChild(editButton);

                const deleteButton = document.createElement("button");
                deleteButton.type = "button";
                deleteButton.textContent = "Delete";
                deleteButton.addEventListener("click", async () => {
                    if (!confirm(`Delete the team "${team.name}"?`)) {
                        return;
                    }

                    deleteButton.disabled = true;

                    try {
                        await apiRequest(
                            `/api/league/admin/teams/${team.id}`,
                            { method: "DELETE" }
                        );

                        resetTeamForm();
                        await window.loadAdminTeams();
                    } catch (error) {
                        showTeamError(error.message);
                        deleteButton.disabled = false;
                    }
                });
                card.appendChild(deleteButton);

                adminTeamList.appendChild(card);
            });

            if (teamCount) {
                teamCount.textContent = String(currentTeams.length);
            }

            if (adminTeamCount) {
                adminTeamCount.textContent = String(currentTeams.length);
            }

            if (adminPlayerCount) {
                adminPlayerCount.textContent = String(
                    currentTeams.reduce(
                        (total, team) => total + (team.players || []).length,
                        0
                    )
                );
            }
        } catch (error) {
            console.error("Could not load teams:", error);
            adminTeamList.textContent = error.message;
        }
    }

    if (addTeamButton) {
        addTeamButton.addEventListener("click", openNewTeamForm);
    }

    if (cancelTeamButton) {
        cancelTeamButton.addEventListener("click", resetTeamForm);
    }

    if (teamForm) {
        teamForm.addEventListener("submit", async event => {
            event.preventDefault();
            clearTeamError();

            const teamId = teamIdInput.value.trim();
            const saveButton = document.getElementById("save-team");

            if (saveButton) saveButton.disabled = true;

            try {
                const payload = getTeamFormData();

                await apiRequest(
                    teamId
                        ? `/api/league/admin/teams/${teamId}`
                        : "/api/league/admin/teams",
                    {
                        method: teamId ? "PUT" : "POST",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify(payload)
                    }
                );

                resetTeamForm();
                await window.loadAdminTeams();
            } catch (error) {
                showTeamError(error.message);
            } finally {
                if (saveButton) saveButton.disabled = false;
            }
        });
    }


    function showLogin() {
        if (adminLoginPanel) adminLoginPanel.hidden = false;
        if (adminDashboard) adminDashboard.hidden = true;
    }

    function showDashboard() {
        if (adminLoginPanel) adminLoginPanel.hidden = true;
        if (adminDashboard) adminDashboard.hidden = false;

        switchAdminTab("overview");
        window.loadAdminTeams();
        loadAdminSchedule();
    }

    function showLoginError(message) {
        if (!adminLoginError) return;

        adminLoginError.textContent = message;
        adminLoginError.hidden = false;
    }

    async function checkAdminSession() {
        try {
            const data = await apiRequest("/api/league/admin/session");

            if (data.authenticated) {
                showDashboard();
            } else {
                showLogin();
            }
        } catch (error) {
            console.error("Could not check admin session:", error);
            showLogin();
        }
    }

    if (adminLoginForm) {
        adminLoginForm.addEventListener("submit", async event => {
            event.preventDefault();

            if (adminLoginError) {
                adminLoginError.hidden = true;
            }

            const password = adminPassword?.value || "";

            const submitButton = adminLoginForm.querySelector(
                'button[type="submit"]'
            );

            if (submitButton) submitButton.disabled = true;

            try {
                await apiRequest("/api/league/admin/login", {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({ password })
                });

                adminLoginForm.reset();
                showDashboard();

            } catch (error) {
                showLoginError(error.message);

            } finally {
                if (submitButton) submitButton.disabled = false;
            }
        });
    }

    // =========================================
    // ADMIN LOGOUT
    // =========================================

    async function logoutAdmin() {
        try {
            await apiRequest("/api/league/admin/logout", {
                method: "POST"
            });
        } catch (error) {
            console.error("Logout request failed:", error);
        }

        resetTeamForm();
        showLogin();

        if (adminPassword) {
            adminPassword.value = "";
        }
    }

    const adminLogout = document.getElementById("admin-logout");

    if (adminLogout) {
        adminLogout.addEventListener("click", logoutAdmin);
    }

    // =========================================
    // OPEN / CLOSE ADMIN PANEL
    // =========================================

    function openAdmin() {
        if (!adminOverlay) return;

        adminOverlay.hidden = false;
        document.body.style.overflow = "hidden";

        checkAdminSession();

        if (adminClose) adminClose.focus();
    }

    function closeAdmin() {
        if (!adminOverlay) return;

        adminOverlay.hidden = true;
        document.body.style.overflow = "";

        if (adminOpen) adminOpen.focus();
    }

    if (adminOpen) adminOpen.addEventListener("click", openAdmin);
    if (adminClose) adminClose.addEventListener("click", closeAdmin);

    if (adminOverlay) {
        adminOverlay.addEventListener("click", event => {
            if (event.target === adminOverlay) {
                closeAdmin();
            }
        });
    }

    document.addEventListener("keydown", event => {
        if (
            event.key === "Escape" &&
            adminOverlay &&
            !adminOverlay.hidden
        ) {
            closeAdmin();
        }
    });
    loadPublicSchedule();
});
