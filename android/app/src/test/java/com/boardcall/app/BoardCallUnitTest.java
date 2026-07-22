package com.boardcall.app;

import static org.junit.Assert.assertEquals;

import org.junit.Test;

public class BoardCallUnitTest {
    @Test
    public void versionContractMatchesCurrentAndroidRelease() {
        assertEquals(2, BuildConfig.VERSION_CODE);
        assertEquals("1.1.0", BuildConfig.VERSION_NAME);
    }
}
