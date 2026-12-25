package main

import (
	"context"
	"database/sql"

	"github.com/redis/go-redis/v9"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	pb "example.com/users/proto"
)

type Server struct {
	db  *sql.DB
	rdb *redis.Client
}

func (s *Server) GetUser(ctx context.Context, req *pb.GetUserRequest) (*pb.User, error) {
	if req.Id == "" {
		return nil, status.Error(codes.InvalidArgument, "id required")
	}
	if name, err := s.rdb.Get(ctx, "user:"+req.Id).Result(); err == nil {
		return &pb.User{Id: req.Id, Name: name}, nil
	}
	var name string
	row := s.db.QueryRowContext(ctx, "SELECT name FROM users WHERE id = $1", req.Id)
	if err := row.Scan(&name); err != nil {
		return nil, status.Error(codes.NotFound, "no such user")
	}
	s.rdb.Set(ctx, "user:"+req.Id, name, 0)
	return &pb.User{Id: req.Id, Name: name}, nil
}
