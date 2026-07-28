package com.boardcalls.core.networking

import com.boardcalls.core.models.AppError

sealed interface NetworkResult<out T> {
    data class Success<T>(val value: T) : NetworkResult<T>
    data class Failure(val error: AppError) : NetworkResult<Nothing>
}
