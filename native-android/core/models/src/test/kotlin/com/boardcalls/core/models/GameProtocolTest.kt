package com.boardcalls.core.models

import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class GameProtocolTest {

    @Test
    fun `serialize MatchmakingJoinRequest`() {
        val request = MatchmakingJoinRequest(minutes = 5, mode = "blitz")
        val json = gameProtocolJson.encodeToString(request)
        assertTrue(json.contains("\"minutes\":5"))
        assertTrue(json.contains("\"mode\":\"blitz\""))
    }

    @Test
    fun `serialize MatchmakingJoinRequest defaults`() {
        val request = MatchmakingJoinRequest(minutes = 3)
        val json = gameProtocolJson.encodeToString(request)
        assertTrue(json.contains("\"minutes\":3"))
    }

    @Test
    fun `serialize PingPayload`() {
        val payload = PingPayload(sentAt = 12345L)
        val json = gameProtocolJson.encodeToString(payload)
        assertEquals("""{"sentAt":12345}""", json)
    }

    @Test
    fun `serialize MovePayload with all fields`() {
        val payload = MovePayload(
            requestId = "req-1",
            move = ClientMove(from = MoveCoord(1, 2), to = MoveCoord(3, 4), promotion = "queen"),
            expectedPositionRevision = 5,
            expectedRevision = 10,
        )
        val json = gameProtocolJson.encodeToString(payload)
        assertTrue(json.contains("\"requestId\":\"req-1\""))
        assertTrue(json.contains("\"from\":{\"row\":1,\"col\":2}"))
        assertTrue(json.contains("\"to\":{\"row\":3,\"col\":4}"))
        assertTrue(json.contains("\"expectedPositionRevision\":5"))
        assertTrue(json.contains("\"expectedRevision\":10"))
    }

    @Test
    fun `serialize MovePayload with promotion`() {
        val payload = MovePayload(
            requestId = "req-2",
            move = ClientMove(from = MoveCoord(6, 0), to = MoveCoord(7, 0), promotion = "knight"),
        )
        val json = gameProtocolJson.encodeToString(payload)
        assertTrue(json.contains("\"promotion\":\"knight\""))
    }

    @Test
    fun `serialize MovePayload without optional fields`() {
        val payload = MovePayload(
            requestId = "req-3",
            move = ClientMove(from = MoveCoord(0, 0), to = MoveCoord(1, 1)),
        )
        val json = gameProtocolJson.encodeToString(payload)
        assertFalse(json.contains("expectedPositionRevision"))
        assertFalse(json.contains("expectedRevision"))
        assertFalse(json.contains("promotion"))
    }

    @Test
    fun `serialize RematchResponsePayload`() {
        val payload = RematchResponsePayload(requestId = "rr-1", action = "accept")
        val json = gameProtocolJson.encodeToString(payload)
        assertEquals("""{"requestId":"rr-1","action":"accept"}""", json)
    }

    @Test
    fun `serialize RematchCancelPayload`() {
        val payload = RematchCancelPayload(requestId = "rc-1")
        val json = gameProtocolJson.encodeToString(payload)
        assertEquals("""{"requestId":"rc-1"}""", json)
    }

    @Test
    fun `serialize DrawRequestBody with action`() {
        val body = DrawRequestBody(action = "offer")
        val json = gameProtocolJson.encodeToString(body)
        assertEquals("""{"action":"offer"}""", json)
    }

    @Test
    fun `deserialize ReadyPayload with all fields`() {
        val json = """
            {
                "match": {
                    "id": "m1",
                    "playerColor": "black",
                    "opponent": {"username": "p2"},
                    "minutes": 5,
                    "timing": {"serverNow": 1000, "turnStartedAt": 500},
                    "game": {"board": [[null]], "turn": "white"}
                },
                "serverNow": 2000
            }
        """.trimIndent()
        val payload = gameProtocolJson.decodeFromString<ReadyPayload>(json)
        assertEquals("m1", payload.match.id)
        assertEquals("black", payload.match.playerColor)
        assertEquals(2000L, payload.serverNow)
        assertNull(payload.rtcConfig)
    }

    @Test
    fun `deserialize ReadyPayload with rtcConfig`() {
        val json = """
            {
                "match": {
                    "id": "m2",
                    "playerColor": "white",
                    "opponent": {"username": "p2"},
                    "minutes": 3,
                    "timing": {"serverNow": 100, "turnStartedAt": 50},
                    "game": {"board": [[null]], "turn": "black"}
                },
                "rtcConfig": "ice-servers-url",
                "serverNow": 150
            }
        """.trimIndent()
        val payload = gameProtocolJson.decodeFromString<ReadyPayload>(json)
        assertEquals("ice-servers-url", payload.rtcConfig)
    }

    @Test
    fun `deserialize PongPayload`() {
        val json = """{"sentAt":123,"serverNow":456}"""
        val payload = gameProtocolJson.decodeFromString<PongPayload>(json)
        assertEquals(123L, payload.sentAt)
        assertEquals(456L, payload.serverNow)
    }

    @Test
    fun `deserialize MatchSnapshotPayload with requestId and cause`() {
        val json = """
            {
                "cause": "move",
                "requestId": "req-1",
                "match": {
                    "id": "m1",
                    "playerColor": "white",
                    "opponent": {"username": "p2"},
                    "minutes": 10,
                    "timing": {"serverNow": 1, "turnStartedAt": 0},
                    "game": {"board": [[null]], "turn": "white"}
                }
            }
        """.trimIndent()
        val payload = gameProtocolJson.decodeFromString<MatchSnapshotPayload>(json)
        assertEquals("move", payload.cause)
        assertEquals("req-1", payload.requestId)
        assertEquals("m1", payload.match.id)
    }

    @Test
    fun `deserialize MatchSnapshotPayload sync cause`() {
        val json = """
            {
                "match": {
                    "id": "m2",
                    "playerColor": "black",
                    "opponent": {"username": "p2"},
                    "minutes": 5,
                    "timing": {"serverNow": 1, "turnStartedAt": 0},
                    "game": {"board": [[null]], "turn": "black"}
                }
            }
        """.trimIndent()
        val payload = gameProtocolJson.decodeFromString<MatchSnapshotPayload>(json)
        assertEquals("sync", payload.cause)
        assertNull(payload.requestId)
    }

    @Test
    fun `deserialize ErrorPayload with all fields`() {
        val json = """{"message":"Not found","code":"MATCH_NOT_FOUND","status":404,"requestId":"req-1"}"""
        val payload = gameProtocolJson.decodeFromString<ErrorPayload>(json)
        assertEquals("Not found", payload.message)
        assertEquals("MATCH_NOT_FOUND", payload.code)
        assertEquals(404, payload.status)
        assertEquals("req-1", payload.requestId)
        assertNull(payload.match)
    }

    @Test
    fun `deserialize ErrorPayload with match snapshot`() {
        val json = """
            {
                "message":"Illegal move",
                "code":"ILLEGAL_MOVE",
                "status":400,
                "match": {
                    "id":"m1",
                    "playerColor":"white",
                    "opponent":{"username":"p2"},
                    "minutes":5,
                    "timing":{"serverNow":1,"turnStartedAt":0},
                    "game":{"board":[[null]],"turn":"white"}
                }
            }
        """.trimIndent()
        val payload = gameProtocolJson.decodeFromString<ErrorPayload>(json)
        assertNotNull(payload.match)
        assertEquals("m1", payload.match!!.id)
    }

    @Test
    fun `deserialize PeerPresencePayload connected true`() {
        val json = """{"connected":true}"""
        val payload = gameProtocolJson.decodeFromString<PeerPresencePayload>(json)
        assertTrue(payload.connected)
    }

    @Test
    fun `deserialize PeerPresencePayload connected false`() {
        val json = """{"connected":false}"""
        val payload = gameProtocolJson.decodeFromString<PeerPresencePayload>(json)
        assertFalse(payload.connected)
    }

    @Test
    fun `deserialize RematchEventPayload`() {
        val json = """
            {
                "request": {
                    "id": "rr-1",
                    "direction": "outgoing",
                    "previousMatchId": "pm-1",
                    "player": {"username": "p1"},
                    "settings": {"minutes": 5},
                    "createdAt": 1000,
                    "expiresAt": 2000
                }
            }
        """.trimIndent()
        val payload = gameProtocolJson.decodeFromString<RematchEventPayload>(json)
        assertEquals("rr-1", payload.request.id)
        assertEquals("outgoing", payload.request.direction)
        assertEquals("pending", payload.request.status)
        assertEquals(5, payload.request.settings.minutes)
    }

    @Test
    fun `deserialize RematchErrorPayload`() {
        val json = """{"message":"Declined","code":"REMATCH_DECLINED","status":400}"""
        val payload = gameProtocolJson.decodeFromString<RematchErrorPayload>(json)
        assertEquals("Declined", payload.message)
        assertEquals("REMATCH_DECLINED", payload.code)
        assertEquals(400, payload.status)
    }

    @Test
    fun `deserialize full MatchSnapshot with game state board and clocks`() {
        val json = """
            {
                "id": "ms-1",
                "playerColor": "white",
                "opponent": {
                    "username": "opp",
                    "avatar": "avatar-url",
                    "countryCode": "US",
                    "rating": 1600,
                    "role": "mod"
                },
                "minutes": 15,
                "mode": "competitive",
                "rated": true,
                "source": "lobby",
                "revision": 3,
                "positionRevision": 2,
                "timing": {
                    "serverNow": 5000,
                    "turnStartedAt": 4000,
                    "turnDeadlineAt": 6000
                },
                "game": {
                    "board": [
                        [{"type":"rook","color":"black"},{"type":"knight","color":"black"},null,null,null,null,null,null],
                        [null,null,null,null,null,null,null,null],
                        [null,null,null,null,null,null,null,null],
                        [null,null,null,null,null,null,null,null],
                        [null,null,null,null,null,null,null,null],
                        [null,null,null,null,null,null,null,null],
                        [null,null,null,null,null,null,null,null],
                        [null,null,null,null,null,null,{"type":"king","color":"white"},null]
                    ],
                    "turn": "white",
                    "halfmove": 20,
                    "fullmove": 10,
                    "status": "active",
                    "clocks": {"white": 300.5, "black": 120.0}
                },
                "messages": [
                    {"id":"msg-1","text":"hi","username":"opp","createdAt":100}
                ]
            }
        """.trimIndent()
        val snapshot = gameProtocolJson.decodeFromString<MatchSnapshot>(json)
        assertEquals("ms-1", snapshot.id)
        assertEquals("opp", snapshot.opponent.username)
        assertEquals(1600, snapshot.opponent.rating)
        assertEquals("mod", snapshot.opponent.role)
        assertEquals("avatar-url", snapshot.opponent.avatar)
        assertEquals("US", snapshot.opponent.countryCode)
        assertEquals(15, snapshot.minutes)
        assertEquals("competitive", snapshot.mode)
        assertEquals("lobby", snapshot.source)
        assertTrue(snapshot.rated)
        assertEquals(3, snapshot.revision)
        assertEquals(2, snapshot.positionRevision)
        assertEquals(5000L, snapshot.timing.serverNow)
        assertEquals(4000L, snapshot.timing.turnStartedAt)
        assertEquals(6000L, snapshot.timing.turnDeadlineAt)
        assertEquals(20, snapshot.game.halfmove)
        assertEquals(10, snapshot.game.fullmove)
        assertEquals("active", snapshot.game.status)
        assertEquals(300.5, snapshot.game.clocks["white"]!!, 0.001)
        assertEquals(120.0, snapshot.game.clocks["black"]!!, 0.001)
        assertEquals(1, snapshot.messages.size)
        assertEquals("msg-1", snapshot.messages[0].id)
    }

    @Test
    fun `deserialize MatchSnapshot with rating result`() {
        val json = """
            {
                "id": "ms-2",
                "playerColor": "white",
                "opponent": {"username": "opp"},
                "minutes": 5,
                "timing": {"serverNow": 1, "turnStartedAt": 0},
                "game": {"board": [[null]], "turn": "white"},
                "ratingResult": {"before": 1200, "after": 1215}
            }
        """.trimIndent()
        val snapshot = gameProtocolJson.decodeFromString<MatchSnapshot>(json)
        assertNotNull(snapshot.ratingResult)
        assertEquals(1200, snapshot.ratingResult!!.before)
        assertEquals(1215, snapshot.ratingResult!!.after)
    }

    @Test
    fun `deserialize MatchSnapshot with draw offer`() {
        val json = """
            {
                "id": "ms-3",
                "playerColor": "black",
                "opponent": {"username": "opp"},
                "minutes": 3,
                "timing": {"serverNow": 1, "turnStartedAt": 0},
                "game": {"board": [[null]], "turn": "black"},
                "drawOffer": true,
                "drawOfferPending": true
            }
        """.trimIndent()
        val snapshot = gameProtocolJson.decodeFromString<MatchSnapshot>(json)
        assertTrue(snapshot.drawOffer)
        assertTrue(snapshot.drawOfferPending)
    }

    @Test
    fun `deserialize MatchSnapshot with en passant target`() {
        val json = """
            {
                "id": "ms-4",
                "playerColor": "white",
                "opponent": {"username": "opp"},
                "minutes": 5,
                "timing": {"serverNow": 1, "turnStartedAt": 0},
                "game": {
                    "board": [[null]],
                    "turn": "black",
                    "enPassant": {"row": 3, "col": 5}
                }
            }
        """.trimIndent()
        val snapshot = gameProtocolJson.decodeFromString<MatchSnapshot>(json)
        assertNotNull(snapshot.game.enPassant)
        assertEquals(3, snapshot.game.enPassant!!.row)
        assertEquals(5, snapshot.game.enPassant!!.col)
    }

    @Test
    fun `deserialize GameState with full board position`() {
        val json = """
            {
                "board": [
                    [{"type":"rook","color":"black"},{"type":"knight","color":"black"},{"type":"bishop","color":"black"},{"type":"queen","color":"black"},{"type":"king","color":"black"},{"type":"bishop","color":"black"},{"type":"knight","color":"black"},{"type":"rook","color":"black"}],
                    [{"type":"pawn","color":"black"},{"type":"pawn","color":"black"},{"type":"pawn","color":"black"},{"type":"pawn","color":"black"},{"type":"pawn","color":"black"},{"type":"pawn","color":"black"},{"type":"pawn","color":"black"},{"type":"pawn","color":"black"}],
                    [null,null,null,null,null,null,null,null],
                    [null,null,null,null,null,null,null,null],
                    [null,null,null,null,null,null,null,null],
                    [null,null,null,null,null,null,null,null],
                    [{"type":"pawn","color":"white"},{"type":"pawn","color":"white"},{"type":"pawn","color":"white"},{"type":"pawn","color":"white"},{"type":"pawn","color":"white"},{"type":"pawn","color":"white"},{"type":"pawn","color":"white"},{"type":"pawn","color":"white"}],
                    [{"type":"rook","color":"white"},{"type":"knight","color":"white"},{"type":"bishop","color":"white"},{"type":"queen","color":"white"},{"type":"king","color":"white"},{"type":"bishop","color":"white"},{"type":"knight","color":"white"},{"type":"rook","color":"white"}]
                ],
                "turn": "white"
            }
        """.trimIndent()
        val state = gameProtocolJson.decodeFromString<GameState>(json)
        assertEquals(8, state.board.size)
        assertEquals(8, state.board[0].size)
        assertNotNull(state.board[0][0])
        assertEquals("rook", state.board[0][0]!!.type)
        assertEquals("black", state.board[0][0]!!.color)
        assertEquals("knight", state.board[0][1]!!.type)
        assertEquals("king", state.board[7][4]!!.type)
        assertEquals("white", state.board[7][4]!!.color)
        assertNull(state.board[2][0])
    }

    @Test
    fun `deserialize GameState with empty squares`() {
        val json = """
            {
                "board": [
                    [null,null,null,null,null,null,null,null],
                    [null,null,null,null,null,null,null,null],
                    [null,{"type":"pawn","color":"white"},null,null,null,null,null,null],
                    [null,null,null,null,null,null,null,null],
                    [null,null,null,null,null,null,null,null],
                    [null,null,null,null,null,null,null,null],
                    [null,null,null,null,null,null,null,null],
                    [null,null,null,null,null,null,null,null]
                ],
                "turn": "white"
            }
        """.trimIndent()
        val state = gameProtocolJson.decodeFromString<GameState>(json)
        assertNull(state.board[0][0])
        assertNull(state.board[0][7])
        assertNotNull(state.board[2][1])
        assertEquals("pawn", state.board[2][1]!!.type)
        assertEquals("white", state.board[2][1]!!.color)
    }

    @Test
    fun `deserialize GameState with castling rights`() {
        val json = """
            {
                "board": [[null]],
                "turn": "white",
                "castling": {
                    "white": {"k": false, "q": false},
                    "black": {"k": true, "q": false}
                }
            }
        """.trimIndent()
        val state = gameProtocolJson.decodeFromString<GameState>(json)
        assertFalse(state.castling["white"]!!.k)
        assertFalse(state.castling["white"]!!.q)
        assertTrue(state.castling["black"]!!.k)
        assertFalse(state.castling["black"]!!.q)
    }

    @Test
    fun `deserialize GameState with clocks`() {
        val json = """
            {
                "board": [[null]],
                "turn": "black",
                "clocks": {"white": 10.5, "black": 8.2}
            }
        """.trimIndent()
        val state = gameProtocolJson.decodeFromString<GameState>(json)
        assertEquals(10.5, state.clocks["white"]!!, 0.001)
        assertEquals(8.2, state.clocks["black"]!!, 0.001)
    }

    @Test
    fun `deserialize GameState with position keys`() {
        val json = """
            {
                "board": [[null]],
                "turn": "white",
                "positionKeys": ["abc123", "def456"]
            }
        """.trimIndent()
        val state = gameProtocolJson.decodeFromString<GameState>(json)
        assertEquals(2, state.positionKeys.size)
        assertEquals("abc123", state.positionKeys[0])
        assertEquals("def456", state.positionKeys[1])
    }

    @Test
    fun `deserialize GameState in terminated state`() {
        val json = """
            {
                "board": [[null]],
                "turn": "white",
                "status": "checkmate",
                "winner": "black"
            }
        """.trimIndent()
        val state = gameProtocolJson.decodeFromString<GameState>(json)
        assertEquals("checkmate", state.status)
        assertEquals("black", state.winner)
    }

    @Test
    fun `unknown event type ignored with ignoreUnknownKeys`() {
        val json = """{"event":"unknown","data":{}}"""
        val element = gameProtocolJson.parseToJsonElement(json)
        assertNotNull(element)
    }

    @Test(expected = SerializationException::class)
    fun `missing required fields throws exception`() {
        val json = """{"board":[[null]]}"""
        gameProtocolJson.decodeFromString<ReadyPayload>(json)
    }

    @Test
    fun `invalid field values handled with coercion`() {
        val json = """
            {
                "board": [[null]],
                "turn": "white",
                "halfmove": -1
            }
        """.trimIndent()
        val state = gameProtocolJson.decodeFromString<GameState>(json)
        assertEquals(-1, state.halfmove)
    }

    @Test(expected = SerializationException::class)
    fun `malformed JSON throws exception`() {
        val json = """{not valid json}"""
        gameProtocolJson.decodeFromString<GameState>(json)
    }

    @Test
    fun `extra fields are ignored for forward compatibility`() {
        val json = """
            {
                "id": "m1",
                "playerColor": "white",
                "opponent": {"username": "p2"},
                "minutes": 5,
                "timing": {"serverNow": 1, "turnStartedAt": 0},
                "game": {"board": [[null]], "turn": "white"},
                "futureField": "shouldBeIgnored",
                "unknownObject": {"nested": true}
            }
        """.trimIndent()
        val snapshot = gameProtocolJson.decodeFromString<MatchSnapshot>(json)
        assertEquals("m1", snapshot.id)
    }

    @Test
    fun `ServerEventTypes constants match expected strings`() {
        assertEquals("ready", ServerEventTypes.READY)
        assertEquals("pong", ServerEventTypes.PONG)
        assertEquals("match-snapshot", ServerEventTypes.MATCH_SNAPSHOT)
        assertEquals("error", ServerEventTypes.ERROR)
        assertEquals("peer-presence", ServerEventTypes.PEER_PRESENCE)
        assertEquals("rematch-request", ServerEventTypes.REMATCH_REQUEST)
        assertEquals("rematch-accepted", ServerEventTypes.REMATCH_ACCEPTED)
        assertEquals("rematch-declined", ServerEventTypes.REMATCH_DECLINED)
        assertEquals("rematch-cancelled", ServerEventTypes.REMATCH_CANCELLED)
        assertEquals("rematch-expired", ServerEventTypes.REMATCH_EXPIRED)
        assertEquals("rematch-error", ServerEventTypes.REMATCH_ERROR)
    }

    @Test
    fun `ClientEventTypes constants match expected strings`() {
        assertEquals("ping", ClientEventTypes.PING)
        assertEquals("move", ClientEventTypes.MOVE)
        assertEquals("rematch-request", ClientEventTypes.REMATCH_REQUEST)
        assertEquals("rematch-response", ClientEventTypes.REMATCH_RESPONSE)
        assertEquals("rematch-cancel", ClientEventTypes.REMATCH_CANCEL)
    }

    @Test
    fun `GameErrorCodes constants match expected strings`() {
        assertEquals("AUTH_REQUIRED", GameErrorCodes.AUTH_REQUIRED)
        assertEquals("ORIGIN_BLOCKED", GameErrorCodes.ORIGIN_BLOCKED)
        assertEquals("RATE_LIMITED", GameErrorCodes.RATE_LIMITED)
        assertEquals("MATCH_NOT_FOUND", GameErrorCodes.MATCH_NOT_FOUND)
        assertEquals("MATCH_COMPLETE", GameErrorCodes.MATCH_COMPLETE)
        assertEquals("STALE_MATCH_REVISION", GameErrorCodes.STALE_MATCH_REVISION)
        assertEquals("NOT_YOUR_TURN", GameErrorCodes.NOT_YOUR_TURN)
        assertEquals("ILLEGAL_MOVE", GameErrorCodes.ILLEGAL_MOVE)
        assertEquals("INVALID_MESSAGE", GameErrorCodes.INVALID_MESSAGE)
        assertEquals("MESSAGE_BLOCKED", GameErrorCodes.MESSAGE_BLOCKED)
        assertEquals("REALTIME_RATE_LIMITED", GameErrorCodes.REALTIME_RATE_LIMITED)
        assertEquals("INVALID_REALTIME_MESSAGE", GameErrorCodes.INVALID_REALTIME_MESSAGE)
        assertEquals("MOVE_ID_REQUIRED", GameErrorCodes.MOVE_ID_REQUIRED)
    }

    @Test
    fun `GameStatus values match expected strings`() {
        assertEquals("active", GameStatus.ACTIVE)
        assertEquals("checkmate", GameStatus.CHECKMATE)
        assertEquals("draw", GameStatus.DRAW)
        assertEquals("resigned", GameStatus.RESIGNED)
        assertEquals("timeout", GameStatus.TIMEOUT)
        assertEquals("stalemate", GameStatus.STALEMATE)
    }

    @Test
    fun `GameStatus isTerminated returns correct results`() {
        assertFalse(GameStatus.isTerminated("active"))
        assertTrue(GameStatus.isTerminated("checkmate"))
        assertTrue(GameStatus.isTerminated("draw"))
        assertTrue(GameStatus.isTerminated("resigned"))
        assertTrue(GameStatus.isTerminated("timeout"))
        assertTrue(GameStatus.isTerminated("stalemate"))
        assertTrue(GameStatus.isTerminated("unknown"))
    }

    @Test
    fun `GameStatus winnerColor returns correct results`() {
        assertEquals("white", GameStatus.winnerColor("checkmate", "white"))
        assertEquals("black", GameStatus.winnerColor("checkmate", "black"))
        assertEquals("white", GameStatus.winnerColor("resigned", "white"))
        assertEquals("black", GameStatus.winnerColor("timeout", "black"))
        assertNull(GameStatus.winnerColor("draw", "white"))
        assertNull(GameStatus.winnerColor("stalemate", "black"))
        assertNull(GameStatus.winnerColor("active", null))
    }

    @Test
    fun `toAlgebraic for a1`() {
        assertEquals("a1", toAlgebraic(7, 0))
    }

    @Test
    fun `toAlgebraic for h8`() {
        assertEquals("h8", toAlgebraic(0, 7))
    }

    @Test
    fun `toAlgebraic for e4`() {
        assertEquals("e4", toAlgebraic(4, 4))
    }

    @Test
    fun `fromAlgebraic for valid squares`() {
        assertEquals(AlgebraicCoord(7, 0), fromAlgebraic("a1"))
        assertEquals(AlgebraicCoord(0, 7), fromAlgebraic("h8"))
        assertEquals(AlgebraicCoord(4, 4), fromAlgebraic("e4"))
    }

    @Test
    fun `fromAlgebraic for invalid square returns null`() {
        assertNull(fromAlgebraic("i1"))
    }

    @Test
    fun `fromAlgebraic for too-short string returns null`() {
        assertNull(fromAlgebraic("a"))
        assertNull(fromAlgebraic(""))
    }

    @Test
    fun `fromAlgebraic for invalid file letter returns null`() {
        assertNull(fromAlgebraic("z1"))
        assertNull(fromAlgebraic("x5"))
    }

    @Test
    fun `fromAlgebraic for invalid rank returns null`() {
        assertNull(fromAlgebraic("ab"))
    }

    @Test
    fun `empty clocks map in GameState`() {
        val json = """
            {
                "board": [[null]],
                "turn": "white",
                "clocks": {}
            }
        """.trimIndent()
        val state = gameProtocolJson.decodeFromString<GameState>(json)
        assertTrue(state.clocks.isEmpty())
    }

    @Test
    fun `negative clock values are handled`() {
        val json = """
            {
                "board": [[null]],
                "turn": "white",
                "clocks": {"white": -1.5, "black": -0.1}
            }
        """.trimIndent()
        val state = gameProtocolJson.decodeFromString<GameState>(json)
        assertEquals(-1.5, state.clocks["white"]!!, 0.001)
        assertEquals(-0.1, state.clocks["black"]!!, 0.001)
    }

    @Test
    fun `board with fewer than 8 rows is handled`() {
        val json = """
            {
                "board": [
                    [{"type":"king","color":"white"},null],
                    [null,{"type":"king","color":"black"}]
                ],
                "turn": "white"
            }
        """.trimIndent()
        val state = gameProtocolJson.decodeFromString<GameState>(json)
        assertEquals(2, state.board.size)
        assertEquals(2, state.board[0].size)
        assertEquals("king", state.board[0][0]!!.type)
        assertEquals("king", state.board[1][1]!!.type)
    }

    @Test
    fun `null promotion in MovePayload is omitted during serialization`() {
        val payload = MovePayload(
            requestId = "req-null",
            move = ClientMove(from = MoveCoord(0, 0), to = MoveCoord(1, 1), promotion = null),
        )
        val json = gameProtocolJson.encodeToString(payload)
        assertFalse(json.contains("promotion"))
    }

    @Test
    fun `empty positionKeys list in GameState`() {
        val json = """
            {
                "board": [[null]],
                "turn": "white",
                "positionKeys": []
            }
        """.trimIndent()
        val state = gameProtocolJson.decodeFromString<GameState>(json)
        assertTrue(state.positionKeys.isEmpty())
    }

    @Test
    fun `blank error message falls back to default when omitted`() {
        val json = """{"code":"AUTH_REQUIRED","status":401}"""
        val payload = gameProtocolJson.decodeFromString<ErrorPayload>(json)
        assertEquals("Request failed", payload.message)
    }

    @Test
    fun `explicitNulls false omits null fields during serialization`() {
        val payload = ErrorPayload(
            message = "test",
            code = "TEST",
            status = 400,
            requestId = null,
            match = null,
        )
        val json = gameProtocolJson.encodeToString(payload)
        assertFalse(json.contains("requestId"))
        assertFalse(json.contains("match"))
        assertTrue(json.contains("\"message\":\"test\""))
        assertTrue(json.contains("\"code\":\"TEST\""))
        assertTrue(json.contains("\"status\":400"))
    }
}
