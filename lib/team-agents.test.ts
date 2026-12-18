import { strict as assert } from "node:assert";
import { test } from "node:test";
import { matchesTeamAgent, TEAM_AGENTS } from "./team-agents";

const expectedTeams: Record<string, string[]> = {
  "Team Oswaldo": [
    "RAUL CANALES GALLEGOS", "THELMA ALONDRA MONSIVAIS HERNANDEZ",
    "JULIUS CARINAN", "BERNADETTER TOROY", "ADRIEL HEZRAÍ GÁMEZ GARCÍA",
    "MARIZ", "DANILYN",
  ],
  "Team Jose": [
    "DENIA NAOMI CAZARES SALAZAR", "FELIX LOPEZ GARZA", "VIVIAN BANIQUED",
    "MIGUEL ANGEL RODRIGUEZ SALAZAR", "NESTOR ALFREDO GOVEA GONZALEZ",
    "FRANCISCO MIGUEL BAUTISTA MADRIGAL",
  ],
  "Team Evanson": [
    "CARLOS FERNANDES", "TYRONE MEREJILDO", "ROSE FERDINAND",
    "KARL NIKKO DE LEON", "MICHAEL NKANTA",
  ],
  "Team Tamara": [
    "JESUS ABELANTONIO MARTINEZ GUZMAN", "PATRICK SAM-MBOMA", "ELAINE BAGANGAN",
    "IMELDA CARDONA CASILLAS", "MICHEL ALEJANDRO SANDOVAL OCHOA",
  ],
};

test("each full roster name matches only its assigned team", () => {
  assert.deepEqual(Object.keys(TEAM_AGENTS), Object.keys(expectedTeams));
  for (const [team, names] of Object.entries(expectedTeams)) {
    assert.equal(TEAM_AGENTS[team].length, names.length);
    for (const name of names) {
      for (const otherTeam of Object.keys(expectedTeams)) {
        assert.equal(matchesTeamAgent(name, otherTeam), team === otherTeam, `${name}: ${otherTeam}`);
      }
    }
  }
});

test("known short names, initials, accents and historical spelling are matched", () => {
  for (const [name, team] of [
    ["  raul  ", "Team Oswaldo"],
    ["Alondra Monsivais Hernandez", "Team Oswaldo"],
    ["Bernadette", "Team Oswaldo"],
    ["Bernadette Toroy", "Team Oswaldo"],
    ["Bernadette Arana", "Team Oswaldo"],
    ["Bernadetter", "Team Oswaldo"],
    ["Adriel Hezrai Gamez Garcia", "Team Oswaldo"],
    ["Adriel Gamez", "Team Oswaldo"],
    ["Denia Cazares", "Team Jose"],
    ["Felix Garza", "Team Jose"],
    ["Nestor Gonzalez", "Team Jose"],
    ["Francisco Bautista", "Team Jose"],
    ["Franscisco Bautista", "Team Jose"],
    ["Miguel R", "Team Jose"],
    ["Miguel Rodriguez Salazar", "Team Jose"],
    ["Franscisco Miguel Bautista Madrigal", "Team Jose"],
    ["Karl Leon", "Team Evanson"],
    ["Jesus Guzman", "Team Tamara"],
    ["Elaine Bagangan", "Team Tamara"],
    ["Michel Sandobal", "Team Tamara"],
    ["Michel Sandoval", "Team Tamara"],
    ["Patrick S", "Team Tamara"],
  ]) {
    assert.equal(matchesTeamAgent(name, team), true, name);
  }
});

test("removed or conflicting names are not included", () => {
  for (const [name, team] of [
    ["Miguel H", "Team Oswaldo"],
    ["Miguel H", "Team Jose"],
    ["Miguel", "Team Jose"],
    ["Roma", "Team Tamara"],
    ["Raul Someone Else", "Team Oswaldo"],
    ["Bernadette Someone Else", "Team Oswaldo"],
    ["M", "Team Jose"],
  ]) {
    assert.equal(matchesTeamAgent(name, team), false, name);
  }
  assert.equal(matchesTeamAgent("Raul", "__proto__"), false);
});

test("requested agents appear only under their team leads", () => {
  for (const [name, team] of [
    ["Mariz", "Team Oswaldo"],
    ["Mariz Example", "Team Oswaldo"],
    ["Danilyn", "Team Oswaldo"],
    ["Danilyn Example", "Team Oswaldo"],
    ["Nestor", "Team Jose"],
    ["Nestor Govea", "Team Jose"],
    ["Vivian", "Team Jose"],
    ["Vivian Baniqued", "Team Jose"],
    ["Vivan", "Team Jose"],
    ["Vivan Baniqued", "Team Jose"],
    ["Elaine", "Team Tamara"],
    ["Elaine Bagangan", "Team Tamara"],
  ]) {
    for (const candidate of Object.keys(TEAM_AGENTS)) {
      assert.equal(matchesTeamAgent(name, candidate), candidate === team, `${name}: ${candidate}`);
    }
  }
  assert.equal(matchesTeamAgent("Mariza", "Team Oswaldo"), false);
  assert.equal(matchesTeamAgent("Danilynn", "Team Oswaldo"), false);
  assert.equal(matchesTeamAgent("Nestorino", "Team Jose"), false);
  assert.equal(matchesTeamAgent("Viviana", "Team Jose"), false);
  assert.equal(matchesTeamAgent("Elaina", "Team Tamara"), false);
});
